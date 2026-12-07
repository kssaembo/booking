import {addDays, backupTables, calendarTypes, dateISO, emptyState, intersects, isDate, kinds, minuteValue, overlaps, periodsFor, roomBlock, roomIcons, seoulMinute, sortReservations, weekday} from './model.mjs';
import {planImport} from './recurrence.mjs';

export class AppError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const reject = (code, message) => { throw new AppError(code, message); };
const bad = message => reject('INVALID', message);
const denied = () => reject('FORBIDDEN', '이 작업을 수행할 권한이 없습니다.');
const find = (records, id) => records.find(item => item.id === id);
const active = records => records.filter(item => item.status === 'active');
const clip = (value, limit, required = true) => {
  if (typeof value !== 'string' || value.trim().length > limit || (required && !value.trim())) bad(`텍스트를 ${required ? '1~' : '최대 '}${limit}자로 입력해 주세요.`);
  return value.trim();
};
const integer = (value, min, max) => {
  if (!Number.isInteger(value) || value < min || value > max) bad(`${min}~${max} 사이의 값을 입력해 주세요.`);
  return value;
};
const place = (list, record) => {
  const index = list.findIndex(item => item.id === record.id);
  if (index === -1) list.push(record);
  else list[index] = record;
};
const verifyDate = date => { if (!isDate(date)) bad('날짜를 확인해 주세요.'); return date; };
const bounds = (start, end, limit) => {
  verifyDate(start); verifyDate(end);
  if (end < start || end > addDays(start, limit)) bad(`조회 날짜를 ${limit + 1}일 이내로 선택해 주세요.`);
};
const inRange = (item, from, to, roomId) => item.date >= from && item.date <= to && (!roomId || item.roomId === roomId);
const viewActions = new Set(['view', 'mine', 'availability', 'adminData', 'adminExport', 'roomImpact', 'importPreview', 'backup']);
export function isWriteAction(action) { return !viewActions.has(action); }

export function processAction(state, request, runtime) {
  const {action, input = {}, auth = {}} = request;
  const settings = state.Settings[0];
  const today = dateISO(runtime.now);
  const nowMinute = seoulMinute(runtime.now);
  const now = new Date(runtime.now).toISOString();
  const adminSession = find(state.Sessions, auth.admin);
  const userSession = find(state.Sessions, auth.user);
  const gateSession = find(state.Sessions, auth.gate);
  const valid = session => session && session.expires > runtime.now;
  const admin = valid(adminSession) && adminSession.role === 'admin' && adminSession.tag === auth.adminTag;
  const user = valid(userSession) && userSession.role === 'user' ? find(state.Users, userSession.userId) : null;
  const group = user?.active ? find(state.Groups, user.groupId) : null;
  const owner = group?.active ? user : null;
  const canSee = Boolean(admin || settings.access === 'public' || (valid(gateSession) && gateSession.role === settings.access && gateSession.tag === auth.gateTag));
  const groupLabel = id => id === '__admin__' ? '관리자' : find(state.Groups, id)?.label ?? '운영 담당';
  const roomName = id => find(state.Rooms, id)?.name ?? '기록 보관 특별실';
  const publicRecord = record => ({
    id: record.id, roomId: record.roomId, roomName: roomName(record.roomId), groupLabel: groupLabel(record.groupId), date: record.date,
    start: record.start, end: record.end, kind: record.kind, purpose: record.purpose, status: record.status, owned: Boolean(owner && owner.id === record.ownerId),
    locked: !record.ownerId, recurring: Boolean(record.ruleId),
    ...(record.ruleId ? {repeat: (() => { const rule = find(state.RecurringRules, record.ruleId); return rule ? {startDate: rule.startDate, endDate: rule.endDate, days: rule.days, mode: rule.mode} : undefined; })()} : {}),
    ...(admin && action !== 'view' ? {groupId: record.groupId, ruleId: record.ruleId, batchId: record.batchId, occurrenceDate: record.occurrenceDate} : {})
  });
  const log = (event, details = '') => {
    state.AuditLogs = state.AuditLogs.filter(item => item.at.slice(0, 10) >= addDays(today, -settings.auditDays)).slice(-1499);
    state.AuditLogs.push({id: runtime.id(), at: now, event, details, role: admin ? '관리자' : '사용자'});
  };
  const pruneSessions = () => { state.Sessions = state.Sessions.filter(item => item.expires > runtime.now); };

  if (action === 'view') {
    const start = input.from ?? today, end = input.to ?? start;
    bounds(start, end, 13);
    const base = {today, minute: nowMinute, demo: Boolean(runtime.demo), title: settings.title, installation: settings.installation, access: settings.access, canSee, admin: Boolean(admin), group: canSee && owner ? group.label : '', groupId: canSee && owner ? group.id : '', userBooking: settings.policy.userBooking};
    if (!canSee) return base;
    const rooms = state.Rooms.filter(item => item.active).sort((a, b) => a.order - b.order);
    const periods = periodsFor(settings, state.Periods);
    return {...base, rooms, periods, policy: settings.policy,
      calendar: state.SchoolCalendar.filter(item => !item.roomId || rooms.some(room => room.id === item.roomId)).filter(item => item.start <= end && item.end >= start),
      reservations: active(state.Reservations).filter(item => inRange(item, start, end, input.roomId) && rooms.some(room => room.id === item.roomId)).sort(sortReservations).map(publicRecord)};
  }

  if (['userLogin', 'adminLogin', 'gateLogin'].includes(action)) {
    const role = action === 'userLogin' ? 'user' : action === 'adminLogin' ? 'admin' : settings.access;
    if (role === 'user' && !canSee) denied();
    if (action === 'gateLogin' && !['school', 'workspace'].includes(role)) denied();
    if (!/^[a-f0-9]{64}$/.test(auth.client ?? '') || !/^[a-f0-9]{64}$/.test(auth.newSession ?? '')) denied();
    state.LoginLimits = state.LoginLimits.filter(item => item.expires > runtime.now);
    const ids = [`${role}:${auth.client}`, `${role}:all`];
    const buckets = ids.map(id => find(state.LoginLimits, id) ?? {id, count: 0, expires: runtime.now + 15 * 60000});
    if (buckets[0].count >= 8 || buckets[1].count >= 120) return {error: 'THROTTLED', message: '인증 시도가 많습니다. 잠시 후 다시 시도해 주세요.'};
    const code = typeof input.code === 'string' && /^\d{6,12}$/.test(input.code) ? input.code : '';
    const codeHash = role === 'user' && code ? runtime.keyed('pin:' + code) : '';
    const candidate = codeHash ? state.Users.find(item => item.active && runtime.same(item.codeHash, codeHash) && find(state.Groups, item.groupId)?.active) : null;
    const verified = role === 'user' ? Boolean(candidate) : auth.proof === role;
    if (!verified) {
      for (const bucket of buckets) place(state.LoginLimits, {...bucket, count: bucket.count + 1});
      return {error: 'AUTH_FAILED', message: '인증 정보를 확인해 주세요.'};
    }
    state.LoginLimits = state.LoginLimits.filter(item => item.id !== ids[0]);
    pruneSessions();
    const currentSession = role === 'user' ? auth.user : role === 'admin' ? auth.admin : auth.gate;
    state.Sessions = state.Sessions.filter(item => item.id !== currentSession);
    const ttl = role === 'admin' ? 8 * 3600 : settings.sessionDays * 86400;
    state.Sessions.push({id: auth.newSession, role, userId: candidate?.id ?? '', expires: runtime.now + ttl * 1000, tag: role === 'admin' ? auth.adminTag : auth.gateTag});
    return {signedIn: true, ttl, group: candidate ? groupLabel(candidate.groupId) : ''};
  }
  if (action === 'logout') {
    const token = input.role === 'admin' ? auth.admin : input.role === 'gate' ? auth.gate : auth.user;
    state.Sessions = state.Sessions.filter(item => item.id !== token);
    return {signedOut: true};
  }

  if (!canSee) reject('ACCESS_REQUIRED', '학교 접근 인증이 필요합니다.');
  if (action === 'mine') {
    if (!owner) reject('CODE_REQUIRED', '개인 접속 코드를 입력해 주세요.');
    const start = input.from || (input.past ? addDays(today, -365) : today);
    const end = input.to || (input.past ? today : addDays(today, 365));
    bounds(start, end, 366);
    return state.Reservations.filter(item => item.ownerId === owner.id && inRange(item, start, end, input.roomId) && ((item.date < today || (item.date === today && item.end <= nowMinute)) === Boolean(input.past))).sort(input.past ? (a, b) => sortReservations(b, a) : sortReservations).slice(0, 250).map(publicRecord);
  }
  if (action === 'availability') {
    const {date} = input;
    verifyDate(date);
    const start = minuteValue(input.start), end = minuteValue(input.end);
    if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start) bad('시작과 종료 시간을 확인해 주세요.');
    if (!settings.policy.userBooking || date < today || date > addDays(today, settings.policy.advance) || (date === today && (!settings.policy.sameDay || start < nowMinute)) || end - start > settings.policy.maxMinutes) return [];
    const existing = active(state.Reservations).filter(item => item.date === date);
    return state.Rooms.filter(room => (!room.maxMinutes || end - start <= room.maxMinutes) && !roomBlock(room, date, start, end, settings, state.SchoolCalendar) && !existing.some(item => item.roomId === room.id && overlaps(item, {start, end}))).sort((a, b) => a.order - b.order);
  }
  if (action === 'save' || action === 'cancel') {
    const actingAdmin = admin && input.asAdmin === true;
    if (input.asAdmin && !actingAdmin) denied();
    if (!actingAdmin && !owner) reject('CODE_REQUIRED', '개인 접속 코드를 입력해 주세요.');
    const previous = input.id ? find(state.Reservations, input.id) : null;
    if (input.id && !previous) reject('NOT_FOUND', '예약을 찾을 수 없습니다.');
    if (previous && !actingAdmin && previous.ownerId !== owner?.id) denied();
    if (action === 'cancel' && !previous) bad('취소할 예약을 선택해 주세요.');
    if (previous?.status === 'canceled') {
      if (action === 'cancel') return publicRecord(previous);
      reject('CONFLICT', '이미 취소된 예약입니다.');
    }
    if (previous && !actingAdmin && (previous.date < today || (previous.date === today && previous.start - nowMinute <= settings.policy.editBefore) || (Date.parse(previous.date + 'T00:00:00+09:00') + previous.start * 60000 - runtime.now < settings.policy.editBefore * 60000))) reject('RESTRICTED', '수정·취소 가능 시간이 지났습니다.');
    const scope = actingAdmin && previous?.ruleId ? input.scope || 'one' : 'one';
    if (!['one', 'future', 'all'].includes(scope)) bad('변경 범위를 확인해 주세요.');
    const targets = scope === 'one' ? (previous ? [previous] : []) : active(state.Reservations).filter(item => item.ruleId === previous.ruleId && (item.id === previous.id || !item.exception) && (scope === 'all' || item.occurrenceDate >= previous.occurrenceDate));
    if (action === 'cancel') {
      for (const target of targets) cancelRecord(target, state, now);
      log('예약 취소', `${targets.length}건`);
      return publicRecord(previous);
    }
    const record = makeBooking(input, actingAdmin, owner, previous, state, runtime, now);
    const sameRequest = !previous && record.requestId && state.Reservations.find(item => item.requestId === record.requestId && item.ownerId === record.ownerId);
    if (sameRequest) {
      if (['date', 'start', 'end', 'roomId', 'groupId', 'kind', 'purpose'].some(key => sameRequest[key] !== record[key])) reject('CONFLICT', '이미 다른 예약에 사용된 저장 요청입니다. 다시 열어 주세요.');
      return publicRecord(sameRequest);
    }
    const records = scope === 'one' ? [record] : targets.map(item => ({...item, ...record, id: item.id, requestId: item.requestId, date: item.id === previous.id ? record.date : item.date, occurrenceDate: item.occurrenceDate, exception: item.exception, created: item.created}));
    const changing = new Set(targets.map(item => item.id));
    const reservations = active(state.Reservations).filter(item => !changing.has(item.id));
    for (const next of records) {
      validateBooking(next, state, actingAdmin, today, nowMinute, reservations);
      reservations.push(next);
    }
    for (const next of records) {
      if (next.ruleId) {
        next.exception = true;
        place(state.ReservationExceptions, {id: `${next.ruleId}:${next.occurrenceDate}`, ruleId: next.ruleId, date: next.occurrenceDate, reservationId: next.id, type: 'changed'});
      }
      place(state.Reservations, next);
    }
    log(previous ? '예약 수정' : '예약 등록', `${records.length}건`);
    return publicRecord(records.find(item => item.id === record.id) ?? records[0]);
  }

  if (!admin) denied();
  if (action === 'adminExport') {
    bounds(input.from, input.to, 370);
    const page = integer(input.page ?? 0, 0, 3000);
    const records = state.Reservations.filter(item => inRange(item, input.from, input.to, input.roomId)).sort((a, b) => sortReservations(a, b) || a.id.localeCompare(b.id));
    const version = runtime.hash(records.map(item => `${item.id}:${item.updated}:${item.status}`).join('|'));
    if (input.version && version !== input.version) reject('STALE', '내려받는 동안 예약이 변경되었습니다. 다시 내려받아 주세요.');
    return {total: records.length, version, reservations: records.slice(page * 1000, (page + 1) * 1000).map(publicRecord)};
  }
  if (action === 'roomImpact') {
    if (!find(state.Rooms, input.id)) bad('특별실을 찾을 수 없습니다.');
    const count = state.Reservations.filter(item => item.roomId === input.id).length;
    return {count, references: Boolean(count || state.RecurringRules.some(item => item.roomId === input.id) || state.SchoolCalendar.some(item => item.roomId === input.id))};
  }
  if (action === 'adminData') {
    const from = input.from ?? today, to = input.to ?? addDays(from, 30);
    bounds(from, to, 370);
    const records = state.Reservations.filter(item => inRange(item, from, to, input.roomId) && (input.canceled || item.status === 'active')).sort(sortReservations);
    const page = integer(input.page ?? 0, 0, 3000);
    const filtered = input.search ? records.filter(item => [item.purpose, groupLabel(item.groupId), roomName(item.roomId)].some(label => label.includes(String(input.search)))) : records;
    return {settings, rooms: state.Rooms, periods: state.Periods, groups: state.Groups, users: state.Users.map(({id, groupId, active, created}) => ({id, groupId, active, created, sessions: state.Sessions.filter(item => item.userId === id && item.expires > runtime.now).length})), calendar: state.SchoolCalendar, logs: state.AuditLogs.filter(item => item.at.slice(0, 10) >= addDays(today, -settings.auditDays)).slice(-25).reverse(), batches: state.ImportBatches.slice(-100).reverse().map(({input: previous, ...item}) => ({...item, input: input.batchId === item.id ? previous : undefined})), totals: {reservations: state.Reservations.length, active: active(state.Reservations).length, batches: state.ImportBatches.length}, total: filtered.length, reservations: filtered.slice(page * 100, page * 100 + 100).map(publicRecord)};
  }
  if (action === 'importPreview' || action === 'importCommit') {
    const oldBatch = input.batchId ? find(state.ImportBatches, input.batchId) : null;
    if (input.batchId && oldBatch?.status !== 'active') bad('수정할 일괄 작업이 없습니다.');
    if (action === 'importCommit') {
      if (!/^[a-f0-9-]{36}$/.test(input.operation ?? '')) bad('등록 작업 번호를 확인해 주세요.');
      const existing = state.ImportBatches.find(item => item.operation === input.operation);
      if (existing) return {batchId: existing.id, saved: existing.count, retried: true};
    }
    let plan;
    try { plan = planImport(input, state, runtime.hash, oldBatch?.id); } catch (error) { bad(error.message); }
    if (action === 'importPreview') return plan.preview;
    if (plan.duplicate) return {batchId: plan.duplicate.id, saved: plan.duplicate.count, retried: true};
    if (plan.preview.errors.length) bad('입력 오류를 먼저 수정해 주세요.');
    if (input.stamp !== plan.preview.stamp) reject('STALE', '시간표가 변경되었습니다. 미리보기를 다시 확인해 주세요.');
    if (plan.conflicts.length && !['skip', 'replace'].includes(input.strategy)) reject('CONFLICT', '충돌 처리 방법을 선택해 주세요.');
    if (input.strategy === 'replace' && plan.conflicts.some(item => !item.replaceable)) reject('CONFLICT', '기존 예약 대체로 해결할 수 없는 충돌이 있습니다.');
    if (input.strategy === 'replace' && input.confirm !== '대체') bad('기존 예약 대체를 확인해 주세요.');
    const candidates = plan.candidates.filter(item => !item.collision || input.strategy === 'replace');
    if (!candidates.length && !oldBatch) bad('등록 가능한 예약이 없습니다.');
    const batchId = oldBatch?.id ?? runtime.id();
    const existingRules = state.RecurringRules.filter(rule => rule.batchId === batchId);
    const usedRules = new Set();
    const ruleMap = new Map();
    for (const rule of plan.rules) {
      const same = existingRules.find(item => item.key === rule.key && !usedRules.has(item.id)) || existingRules.find(item => item.stableKey === rule.stableKey && item.row === rule.row && !usedRules.has(item.id)) || existingRules.find(item => item.row === rule.row && !usedRules.has(item.id));
      const ruleId = same?.id ?? runtime.id();
      usedRules.add(ruleId);
      ruleMap.set(rule.key, ruleId);
      place(state.RecurringRules, {...rule, id: ruleId, batchId});
    }
    if (oldBatch) {
      for (const record of active(state.Reservations).filter(item => item.batchId === batchId && !item.exception)) {
        record.status = 'canceled'; record.updated = now;
      }
    }
    const byOccurrence = new Map(state.Reservations.filter(item => item.batchId === batchId && !item.exception).map(item => [`${item.ruleId}|${item.occurrenceDate}`, item]));
    const replaced = new Set(candidates.flatMap(item => item.collision?.existing ?? []));
    const reservationMap = new Map(state.Reservations.map(item => [item.id, item]));
    for (const id of replaced) {
      const hit = reservationMap.get(id);
      if (hit) cancelRecord(hit, state, now);
    }
    for (const {record} of candidates) {
      const ruleId = ruleMap.get(record.key);
      const prior = byOccurrence.get(`${ruleId}|${record.date}`);
      const {row, key, ...fields} = record;
      const saved = {...fields, id: prior?.id ?? runtime.id(), ownerId: '', ruleId, occurrenceDate: record.date, batchId, status: 'active', created: prior?.created ?? now, updated: now};
      if (prior) Object.assign(prior, saved);
      else state.Reservations.push(saved);
    }
    place(state.ImportBatches, {id: batchId, operation: input.operation, fingerprint: plan.fingerprint, status: 'active', at: now, count: candidates.length, source: plan.rules.length, skipped: plan.candidates.length - candidates.length, input: {rows: input.rows, options: input.options}});
    log(oldBatch ? '일괄 예약 수정' : '일괄 예약 등록', `${candidates.length}건`);
    return {batchId, saved: candidates.length, skipped: plan.candidates.length - candidates.length};
  }
  if (action === 'cancelBatch' || action === 'bulkCancel') {
    if (input.confirm !== '취소') bad('일괄 취소를 확인해 주세요.');
    const batch = action === 'cancelBatch' ? find(state.ImportBatches, input.id) : null;
    if (action === 'cancelBatch' && !batch) bad('일괄 작업을 찾을 수 없습니다.');
    const ids = new Set(!batch && Array.isArray(input.ids) ? input.ids : []);
    const records = active(state.Reservations).filter(item => batch ? item.batchId === batch.id : ids.has(item.id));
    const exceptions = new Map(state.ReservationExceptions.map(item => [item.id, item]));
    for (const record of records) cancelRecord(record, state, now, exceptions);
    state.ReservationExceptions = [...exceptions.values()];
    if (batch) batch.status = 'canceled';
    log('일괄 예약 취소', `${records.length}건`);
    return {count: records.length};
  }
  return administer(state, action, input, runtime, {now, today, log, settings});
}

function cancelRecord(record, state, now, exceptions) {
  record.status = 'canceled'; record.updated = now;
  if (record.ruleId) {
    record.exception = true;
    const exception = {id: `${record.ruleId}:${record.occurrenceDate}`, ruleId: record.ruleId, date: record.occurrenceDate, reservationId: record.id, type: 'canceled'};
    if (exceptions) exceptions.set(exception.id, exception);
    else place(state.ReservationExceptions, exception);
  }
}

function makeBooking(input, admin, owner, previous, state, runtime, now) {
  const start = minuteValue(input.start), end = minuteValue(input.end);
  const groupId = admin ? input.groupId || previous?.groupId : owner.groupId;
  if (!(admin && groupId === '__admin__') && !find(state.Groups, groupId)?.active) bad('사용자를 선택해 주세요.');
  if (!Number.isInteger(start) || !Number.isInteger(end) || start >= end) bad('이용 시간을 확인해 주세요.');
  const kind = admin ? input.kind || previous?.kind || 'regular' : 'regular';
  if (!Object.hasOwn(kinds, kind)) bad('예약 유형을 확인해 주세요.');
  return {...previous, id: previous?.id ?? runtime.id(), requestId: previous?.requestId ?? (/^[a-f0-9-]{36}$/.test(input.requestId ?? '') ? input.requestId : ''),
    roomId: clip(input.roomId, 80), groupId, ownerId: previous?.ownerId ?? (admin ? '' : owner.id), date: verifyDate(input.date), start, end, kind,
    purpose: clip(input.purpose, 100), status: 'active', created: previous?.created ?? now, updated: now};
}

function validateBooking(record, state, admin, today, nowMinute, existing) {
  const settings = state.Settings[0], room = find(state.Rooms, record.roomId);
  const block = roomBlock(room, record.date, record.start, record.end, settings, state.SchoolCalendar, {admin});
  if (block) reject('RESTRICTED', `${record.date} · ${block}`);
  if (!admin) {
    const policy = settings.policy;
    if (!policy.userBooking || (record.date === today && !policy.sameDay) || record.date > addDays(today, policy.advance)) reject('RESTRICTED', '학교 예약 가능 기간을 확인해 주세요.');
    if (record.date < today || (record.date === today && record.start < nowMinute)) reject('RESTRICTED', '이미 지난 시간입니다.');
    if (record.end - record.start > Math.min(policy.maxMinutes, room.maxMinutes || 1440)) reject('RESTRICTED', '최대 연속 이용 시간을 초과했습니다.');
    if (existing.filter(item => item.date === record.date && item.ownerId === record.ownerId).length >= policy.maxDaily) reject('RESTRICTED', '하루 예약 한도를 초과했습니다.');
  }
  if (existing.some(item => intersects(item, record))) reject('CONFLICT', `${record.date}에 이미 예약된 시간입니다. 새로고침 후 빈 시간을 선택해 주세요.`);
}

function administer(state, action, input, runtime, {now, today, log, settings}) {
  if (action === 'roomSave') {
    const prior = find(state.Rooms, input.id);
    if (input.id && !prior) bad('특별실을 찾을 수 없습니다.');
    const name = clip(input.name, 40), description = clip(input.description ?? '', 150, false);
    if (state.Rooms.some(item => item.name === name && item.id !== prior?.id)) bad('이미 사용 중인 특별실 이름입니다.');
    const days = Array.isArray(input.days) ? [...new Set(input.days)].map(value => integer(value, 0, 6)) : [];
    const start = minuteValue(input.start), end = minuteValue(input.end);
    if (!days.length || !Number.isInteger(start) || !Number.isInteger(end) || start >= end) bad('특별실의 운영 요일과 시간을 확인해 주세요.');
    if (!Object.hasOwn(roomIcons, input.icon)) bad('특별실 아이콘을 선택해 주세요.');
    const allowedImages = new Set(['/assets/rooms/gym.jpg','/assets/rooms/multipurpose.jpg','/assets/rooms/future-science.jpg','/assets/rooms/science.jpg','/assets/rooms/etiquette.jpg','/assets/rooms/default.jpg']);
    const image = allowedImages.has(input.image) ? input.image : prior?.image || '/assets/rooms/default.jpg';
    const room = {id: prior?.id ?? runtime.id(), name, description, icon: input.icon, image, days, start, end, maxMinutes: integer(input.maxMinutes ?? 0, 0, 1440), order: prior?.order ?? Math.max(-1, ...state.Rooms.map(item => item.order)) + 1, active: input.active !== false};
    place(state.Rooms, room); log('특별실 설정', room.name); return room;
  }
  if (action === 'roomOrder') {
    if (!Array.isArray(input.ids) || new Set(input.ids).size !== state.Rooms.length || input.ids.length !== state.Rooms.length || input.ids.some(id => !find(state.Rooms, id))) bad('특별실 순서를 다시 불러와 주세요.');
    input.ids.forEach((id, order) => { find(state.Rooms, id).order = order; });
    log('특별실 순서 변경'); return {};
  }
  if (action === 'roomRemove') {
    const room = find(state.Rooms, input.id);
    if (!room) bad('특별실을 찾을 수 없습니다.');
    const count = state.Reservations.filter(item => item.roomId === room.id).length;
    if (count || state.RecurringRules.some(item => item.roomId === room.id) || state.SchoolCalendar.some(item => item.roomId === room.id)) {
      if (input.confirm !== '비활성화') bad(`연결된 예약 ${count}건이 있습니다. 특별실을 비활성화할 수 있습니다.`);
      room.active = false;
    } else {
      if (input.confirm !== '삭제') bad('특별실 삭제를 확인해 주세요.');
      state.Rooms = state.Rooms.filter(item => item.id !== room.id);
    }
    log('특별실 정리', room.name); return {count};
  }
  if (action === 'periodsSave') {
    if (!Array.isArray(input.periods) || input.periods.length > 32) bad('교시 설정을 확인해 주세요.');
    const periods = input.periods.map(item => ({id: find(state.Periods, item.id)?.id ?? runtime.id(), label: clip(item.label, 30), start: minuteValue(item.start), end: minuteValue(item.end), kind: item.kind === 'break' ? 'break' : 'class'}));
    const afterStart = minuteValue(input.afterStart), afterEnd = minuteValue(input.afterEnd), afterStep = integer(input.afterStep, 10, 180);
    if (!Number.isInteger(afterStart) || !Number.isInteger(afterEnd) || afterStart >= afterEnd || periods.some(item => !Number.isInteger(item.start) || !Number.isInteger(item.end) || item.start >= item.end || item.end > afterStart)) bad('교시와 방과후 시간 범위를 확인해 주세요.');
    if (new Set(periods.map(item => item.id)).size !== periods.length || new Set(periods.map(item => item.label)).size !== periods.length || periods.some((item, index) => periods.slice(index + 1).some(other => overlaps(item, other)))) bad('중복되거나 겹치는 교시가 있습니다.');
    state.Periods = periods;
    Object.assign(settings, {afterStart, afterEnd, afterStep}); log('교시·방과후 설정'); return {};
  }
  if (action === 'groupSave' || action === 'createClasses') {
    if (action === 'groupSave') {
      const label = clip(input.label, 40), prior = find(state.Groups, input.id);
      if (state.Groups.some(item => item.label === label && item.id !== prior?.id)) bad('이미 등록된 사용자입니다.');
      place(state.Groups, {id: prior?.id ?? runtime.id(), label, active: input.active !== false});
      if (prior && input.active === false) {
        const groupUsers = new Set(state.Users.filter(user => user.groupId === prior.id).map(user => user.id));
        state.Sessions = state.Sessions.filter(session => !groupUsers.has(session.userId));
      }
    } else {
      if (!Array.isArray(input.counts) || !input.counts.length || input.counts.length > 12) bad('학년별 학급 수를 확인해 주세요.');
      input.counts.forEach((value, index) => {
        for (let section = 1; section <= integer(value, 0, 30); section++) {
          const label = `${index + 1}학년 ${section}반`;
          if (!state.Groups.some(item => item.label === label)) state.Groups.push({id: runtime.id(), label, active: true});
        }
      });
    }
    log('사용자 설정'); return {};
  }
  if (action === 'issueCodes' || action === 'userAction') {
    const target = action === 'userAction' ? find(state.Users, input.id) : null;
    if (action === 'userAction' && !target) bad('접속 코드를 찾을 수 없습니다.');
    if (target) {
      if (!['disable', 'reissue', 'revoke'].includes(input.operation)) bad('코드 관리 작업을 확인해 주세요.');
      state.Sessions = state.Sessions.filter(item => item.userId !== target.id);
      if (input.operation !== 'reissue') {
        if (input.operation === 'disable') target.active = false;
        log(input.operation === 'disable' ? '접속 코드 비활성화' : '사용자 세션 종료'); return {issued: []};
      }
    }
    const groupIds = target ? [target.groupId] : input.groupIds;
    const count = target ? 1 : integer(input.count ?? 1, 1, 10);
    const length = integer(input.length ?? settings.codeLength, 6, 12);
    if (!Array.isArray(groupIds) || !groupIds.length || groupIds.length * count > 200 || groupIds.some(id => !find(state.Groups, id)?.active)) bad('운영 중인 사용자를 선택해 주세요. 한 번에 최대 200개를 발급할 수 있습니다.');
    const issued = [];
    const codeHashes = new Set(state.Users.map(user => user.codeHash));
    for (const groupId of new Set(groupIds)) for (let i = 0; i < count; i++) {
      let code, codeHash;
      for (let attempt = 0; attempt < 50; attempt++) {
        code = runtime.pin(length); codeHash = runtime.keyed('pin:' + code);
        if (!codeHashes.has(codeHash)) break;
      }
      if (codeHashes.has(codeHash)) reject('BUSY', '접속 코드 발급을 다시 시도해 주세요.');
      codeHashes.add(codeHash);
      const user = {id: target?.id ?? runtime.id(), groupId, codeHash, active: true, created: target?.created ?? now};
      place(state.Users, user);
      issued.push({id: user.id, group: find(state.Groups, groupId).label, code});
    }
    log('사용자 접속 코드 발급', `${issued.length}건`); return {issued};
  }
  if (action === 'calendarSave' || action === 'calendarRemove') {
    if (action === 'calendarRemove') {
      if (input.confirm !== '삭제') bad('일정 삭제를 확인해 주세요.');
      state.SchoolCalendar = state.SchoolCalendar.filter(item => item.id !== input.id);
      log('학사일정 삭제'); return {};
    }
    const start = verifyDate(input.start), end = verifyDate(input.end), roomId = input.roomId || '';
    if (end < start || !Object.hasOwn(calendarTypes, input.type) || (roomId && !find(state.Rooms, roomId))) bad('학사일정을 확인해 주세요.');
    const prior = find(state.SchoolCalendar, input.id);
    const item = {id: prior?.id ?? runtime.id(), label: clip(input.label, 60), start, end, type: input.type, roomId};
    const hits = active(state.Reservations).filter(record => inRange(record, start, end, roomId) && (item.type === 'restricted' || (record.ruleId && find(state.RecurringRules, record.ruleId)?.exclusions.includes(item.type))));
    if (hits.length && !input.confirm) return {impact: hits.length, examples: hits.slice(0, 6).map(record => ({date: record.date, purpose: record.purpose}))};
    place(state.SchoolCalendar, item); log('학사일정 설정', item.label); return {saved: true, impact: hits.length};
  }
  if (action === 'settingsSave') {
    const title = clip(input.title, 40), year = clip(input.year ?? '', 10, false);
    if (!['public', 'school', 'workspace'].includes(input.access)) bad('학교 접근 정책을 선택해 주세요.');
    if (input.access !== 'public' && !runtime.demo && !runtime.accessReady?.[input.access]) bad('해당 접근 정책의 배포 환경변수를 먼저 설정해 주세요.');
    if (!Array.isArray(input.terms) || input.terms.length > 10 || input.terms.filter(item => item.kind === 'year').length > 1) bad('학기·학년도 설정을 확인해 주세요.');
    const terms = input.terms.map(item => {
      bounds(item.start, item.end, 370);
      return {id: find(settings.terms, item.id)?.id ?? runtime.id(), kind: item.kind === 'year' ? 'year' : 'term', label: clip(item.label, 40), start: item.start, end: item.end};
    });
    const policy = input.policy ?? {};
    Object.assign(settings, {title, year, terms, access: input.access, codeLength: integer(input.codeLength, 6, 12), auditDays: integer(input.auditDays, 7, 365), sessionDays: integer(input.sessionDays, 1, 30),
      policy: {sameDay: policy.sameDay === true, weekends: policy.weekends === true, advance: integer(policy.advance, 0, 365), maxMinutes: integer(policy.maxMinutes, 10, 1440), maxDaily: integer(policy.maxDaily, 1, 100), editBefore: integer(policy.editBefore, 0, 10080), userBooking: policy.userBooking === true}});
    log('학교 운영 설정'); return {};
  }
  if (action === 'backup') {
    return {format: 'special-room-booking', version: 1, exported: now, data: Object.fromEntries(backupTables.map(name => [name, name === 'Reservations' ? state[name].map(({ownerId, requestId, ...record}) => record) : name === 'Settings' ? state[name].map(({installation, ...settings}) => settings) : state[name]]))};
  }
  if (action === 'newYear') {
    const year = clip(input.year, 10);
    if (!/^20\d\d$/.test(year) || input.confirm !== '학년도 변경') bad('새 학년도를 확인해 주세요.');
    const oldYear = Number(settings.year || today.slice(0, 4));
    const shift = date => {
      const changed = `${Number(date.slice(0, 4)) + Number(year) - oldYear}${date.slice(4)}`;
      return isDate(changed) ? changed : changed.replace(/-29$/, '-28');
    };
    settings.terms = settings.terms.map(item => ({...item, id: runtime.id(), start: shift(item.start), end: shift(item.end)}));
    settings.year = year; log('새 학년도 설정 복사', year); return {};
  }
  if (action === 'restore' || action === 'reset') {
    if (input.confirm !== (action === 'reset' ? '초기화' : '복구')) bad('데이터 변경을 확인해 주세요.');
    const data = action === 'reset' ? emptyState(settings.installation) : verifyBackup(input.backup, settings.installation);
    const access = data.Settings[0].access;
    if (access !== 'public' && !runtime.demo && !runtime.accessReady?.[access]) bad('백업의 접근 정책에 필요한 환경변수를 먼저 설정해 주세요.');
    const existingOwners = new Map(state.Reservations.map(record => [record.id, record.ownerId]));
    for (const key of backupTables) state[key] = data[key];
    if (action === 'restore') {
      for (const record of state.Reservations) {
        const ownerId = existingOwners.get(record.id);
        record.ownerId = find(state.Users, ownerId)?.groupId === record.groupId ? ownerId : '';
        record.requestId = '';
      }
      state.Users = state.Users.filter(user => find(state.Groups, user.groupId));
    } else state.Users = [];
    state.Sessions = state.Sessions.filter(item => item.role === 'admin');
    log(action === 'reset' ? '전체 초기화' : '데이터 복구'); return {};
  }
  if (action === 'revokeAdmins') {
    if (input.confirm !== '세션 종료') bad('관리자 세션 종료를 확인해 주세요.');
    state.Sessions = state.Sessions.filter(item => item.role !== 'admin'); return {};
  }
  reject('NOT_FOUND', '요청한 기능을 찾을 수 없습니다.');
}

function verifyBackup(backup, installation) {
  if (backup?.format !== 'special-room-booking' || backup.version !== 1 || !backup.data || !backupTables.every(name => Array.isArray(backup.data[name]))) bad('지원하는 설정·예약 백업 파일을 선택해 주세요.');
  const data = JSON.parse(JSON.stringify(backup.data));
  for (const name of backupTables) {
    const set = new Set();
    for (const item of data[name]) {
      if (!item || typeof item.id !== 'string' || !item.id || item.id.length > 150 || set.has(item.id)) bad(`백업의 ${name} 식별자를 확인해 주세요.`);
      set.add(item.id);
    }
  }
  const config = data.Settings[0];
  if (data.Settings.length !== 1 || !config?.title || !Array.isArray(config.terms) || !config.policy || !Number.isInteger(config.afterStep) || config.afterStep < 10 || !Number.isInteger(config.afterStart) || !Number.isInteger(config.afterEnd) || config.afterStart < 0 || config.afterEnd > 1440 || config.afterStart >= config.afterEnd || !Number.isInteger(config.sessionDays) || config.sessionDays < 1 || config.sessionDays > 30 || !['public', 'school', 'workspace'].includes(config.access)) bad('백업의 학교 설정을 확인해 주세요.');
  if (data.Rooms.some(item => typeof item.name !== 'string' || !Array.isArray(item.days)) || data.Groups.some(item => typeof item.label !== 'string') || data.Periods.some(item => typeof item.label !== 'string' || !Number.isInteger(item.start) || !Number.isInteger(item.end)) || data.SchoolCalendar.some(item => !isDate(item.start) || !isDate(item.end) || !Object.hasOwn(calendarTypes, item.type))) bad('백업의 특별실, 사용자, 교시 또는 일정을 확인해 주세요.');
  const occupied = new Map();
  for (const record of data.Reservations) {
    if (!isDate(record.date) || !Number.isInteger(record.start) || !Number.isInteger(record.end) || record.start < 0 || record.end > 1440 || record.start >= record.end || !['active', 'canceled'].includes(record.status) || !Object.hasOwn(kinds, record.kind) || !find(data.Rooms, record.roomId) || (record.groupId !== '__admin__' && !find(data.Groups, record.groupId)) || typeof record.purpose !== 'string') bad('백업에 잘못된 예약 행이 있습니다.');
    if (record.status !== 'active') continue;
    const key = `${record.roomId}:${record.date}`;
    const items = occupied.get(key) ?? [];
    if (items.some(item => overlaps(item, record))) bad('백업에 서로 겹치는 예약이 있습니다.');
    occupied.set(key, [...items, record]);
  }
  data.Settings[0].installation = installation;
  return data;
}

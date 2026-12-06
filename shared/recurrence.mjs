import {addDays, calendarTypes, isDate, kinds, minuteValue, overlaps, periodsFor, roomBlock, sortReservations, weekday, weekStart} from './model.mjs';

export const recurrenceModes = {weekly: '매주', fortnight: '격주', weekdays: '특정 요일', dates: '지정 날짜', daily: '매일', term: '학기 전체', year: '학년도 전체'};
export const importHeaders = ['특별실', '예약 유형', '요일', '시작', '종료', '사용자', '수업명', '반복 유형', '적용 시작일', '적용 종료일', '지정 날짜'];

export function datesFor(rule, calendar) {
  const dates = [];
  const datesSelected = new Set(rule.dates);
  const anchor = Date.parse(weekStart(rule.startDate) + 'T00:00:00Z');
  let excluded = 0;
  for (let date = rule.startDate; date <= rule.endDate; date = addDays(date, 1)) {
    const day = weekday(date);
    const week = Math.floor((Date.parse(date + 'T00:00:00Z') - anchor) / 604800000);
    if (rule.mode === 'dates' ? !datesSelected.has(date) : rule.mode !== 'daily' && (!rule.days.includes(day) || (rule.mode === 'fortnight' && week % 2))) continue;
    const blocked = (rule.exclusions.includes('weekend') && [0, 6].includes(day)) || calendar.some(item => (item.type === 'restricted' || rule.exclusions.includes(item.type)) && (!item.roomId || item.roomId === rule.roomId) && date >= item.start && date <= item.end);
    if (blocked) excluded++;
    else dates.push(date);
  }
  return {dates, excluded};
}

function selectValue(items, value, field) {
  return items.find(item => item.id === value || item[field] === String(value ?? '').trim());
}

export function normalizeRule(row, options, state) {
  if (!row || typeof row !== 'object') throw new Error('빈 행입니다.');
  const settings = state.Settings[0];
  const room = selectValue(state.Rooms, row.room, 'name');
  const group = row.group === '__admin__' || String(row.group).trim() === '관리자' ? {id:'__admin__', label:'관리자', active:true} : selectValue(state.Groups, row.group, 'label');
  const periods = periodsFor(settings, state.Periods);
  const start = selectValue(periods, row.start, 'label')?.start ?? minuteValue(row.start);
  const end = selectValue(periods, row.end, 'label')?.end ?? minuteValue(row.end);
  const kind = Object.keys(kinds).find(key => key === row.kind || kinds[key] === row.kind) ?? (!row.kind ? 'fixed' : null);
  const mode = Object.keys(recurrenceModes).find(key => key === row.mode || recurrenceModes[key] === row.mode) ?? (!row.mode ? options.mode || 'weekly' : null);
  const term = mode === 'year' ? settings.terms.find(item => item.kind === 'year') : mode === 'term' ? settings.terms.find(item => item.id === options.termId && item.kind === 'term') : null;
  const startDate = row.from || term?.start || options.from;
  const endDate = row.to || term?.end || options.to;
  const dayAliases = ['일', '월', '화', '수', '목', '금', '토'];
  const sourceDays = Array.isArray(row.days) ? row.days : String(row.days ?? '').split(/[,/\s]+/).filter(Boolean);
  const days = [...new Set(sourceDays.map(day => /^\d$/.test(String(day)) ? Number(day) : dayAliases.indexOf(String(day).replace(/요일$/, ''))))].sort();
  const dates = [...new Set((Array.isArray(row.dates) ? row.dates : String(row.dates ?? '').split(/[,/\s]+/)).filter(Boolean))].sort();
  const exclusions = [...new Set(options.exclusions?.[kind] ?? ['weekend', 'holiday', 'vacation', 'closure', 'event', 'excluded'])].sort();
  const purpose = String(row.purpose ?? '').trim();
  if (!room?.active) throw new Error('운영 중인 특별실 이름을 확인해 주세요.');
  if (!group?.active) throw new Error('사용자 이름을 확인해 주세요.');
  if (!kind || !mode || !(mode in recurrenceModes)) throw new Error('예약 또는 반복 유형을 확인해 주세요.');
  if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start || start < room.start || end > room.end) throw new Error('시작·종료 교시 또는 특별실 운영 시간을 확인해 주세요.');
  if (!isDate(startDate) || !isDate(endDate) || endDate < startDate || endDate > addDays(startDate, 370)) throw new Error('적용 기간을 371일 이내로 지정해 주세요.');
  if (!purpose || purpose.length > 100) throw new Error('수업명을 1~100자로 입력해 주세요.');
  if (days.some(day => day < 0 || day > 6) || (!days.length && !['daily', 'dates'].includes(mode))) throw new Error('반복 요일을 지정해 주세요.');
  if (mode === 'dates' && (!dates.length || dates.some(date => !isDate(date) || date < startDate || date > endDate))) throw new Error('적용 기간 안의 지정 날짜를 확인해 주세요.');
  if (exclusions.some(type => type !== 'weekend' && !Object.hasOwn(calendarTypes, type))) throw new Error('제외 일정 유형을 확인해 주세요.');
  return {roomId: room.id, groupId: group.id, kind, purpose, start, end, mode, days, dates, startDate, endDate, exclusions};
}

export function planImport(input, state, hash, omitBatchId = '') {
  const rows = input?.rows;
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 500) throw new Error('한 번에 1~500개 원본 행을 입력해 주세요.');
  const options = input.options ?? {};
  const errors = [], rules = [], candidates = [], conflicts = [];
  const counts = {};
  let excluded = 0;
  const occupied = new Map();
  const index = record => `${record.roomId}|${record.date}`;
  function addOccupied(record) {
    const key = index(record);
    if (!occupied.has(key)) occupied.set(key, []);
    occupied.get(key).push(record);
  }
  for (const record of state.Reservations) {
    if (record.status !== 'active') continue;
    if (omitBatchId && record.batchId === omitBatchId && !record.exception) continue;
    addOccupied(record);
  }
  const unique = new Set();
  rows.forEach((row, i) => {
    let rule;
    try { rule = normalizeRule(row, options, state); }
    catch (error) { errors.push({row: i + 1, message: error.message}); return; }
    const key = hash(JSON.stringify(rule));
    const stableKey = hash(JSON.stringify([rule.roomId, rule.groupId, rule.kind, rule.days, rule.dates, rule.mode]));
    if (unique.has(key)) { errors.push({row: i + 1, message: '같은 입력 행이 이미 있습니다.'}); return; }
    unique.add(key);
    rules.push({...rule, key, stableKey, row: i + 1});
    const occurrences = datesFor(rule, state.SchoolCalendar);
    excluded += occurrences.excluded;
    if (!occurrences.dates.length) { errors.push({row: i + 1, message: '제외 일정을 적용하면 생성할 예약이 없습니다.'}); return; }
    if (occurrences.dates.length + candidates.length > 5000) throw new Error('한 작업의 생성 한도는 5,000건입니다. 적용 기간이나 특별실을 나누어 등록해 주세요.');
    const replacementRule = omitBatchId && (state.RecurringRules.find(item => item.batchId === omitBatchId && item.key === key) || state.RecurringRules.find(item => item.batchId === omitBatchId && item.stableKey === stableKey && item.row === i + 1) || state.RecurringRules.find(item => item.batchId === omitBatchId && item.row === i + 1));
    const previousExceptions = replacementRule ? new Set(state.ReservationExceptions.filter(item => item.ruleId === replacementRule.id).map(item => item.date)) : null;
    const room = state.Rooms.find(item => item.id === rule.roomId);
    for (const date of occurrences.dates) {
      if (previousExceptions?.has(date)) { excluded++; continue; }
      const record = {roomId: rule.roomId, groupId: rule.groupId, kind: rule.kind, start: rule.start, end: rule.end, purpose: rule.purpose, date, key, row: i + 1};
      const block = roomBlock(room, date, record.start, record.end, state.Settings[0], state.SchoolCalendar, {admin: true});
      const hits = (occupied.get(index(record)) ?? []).filter(other => overlaps(record, other));
      const collision = block || hits.length ? {row: i + 1, date, roomId: room.id, start: record.start, end: record.end, message: block || (hits.some(item => !item.id) ? '입력 행끼리 시간이 겹칩니다.' : '기존 예약과 시간이 겹칩니다.'), existing: hits.filter(item => item.id).map(item => item.id).sort(), replaceable: !block && hits.every(item => item.id && !item.exception)} : null;
      if (collision) conflicts.push(collision);
      if (!collision || collision.replaceable) addOccupied(record);
      candidates.push({record, collision});
      counts[room.id] = (counts[room.id] ?? 0) + 1;
    }
  });
  const fingerprint = hash(JSON.stringify([...unique].sort()));
  const stamp = hash(JSON.stringify([fingerprint, omitBatchId, conflicts, candidates.map(({record}) => [record.key, record.date])]));
  const duplicate = state.ImportBatches.find(batch => batch.status === 'active' && batch.fingerprint === fingerprint && batch.id !== omitBatchId);
  const sorted = candidates.map(item => item.record).sort(sortReservations);
  return {rules, candidates, fingerprint, duplicate, conflicts, preview: {stamp, source: rows.length, generated: candidates.length, excluded, counts, errors, conflicts: conflicts.slice(0, 150), conflictCount: conflicts.length, dates: sorted.slice(0, 150), duplicateId: duplicate?.id ?? ''}};
}

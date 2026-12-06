import {addDays, dateISO, days, isDate, kinds, minuteText, weekday, weekStart} from '/shared/model.mjs';
import {dayFull, defaultTitle, renderSchedule, roomIcon, serviceTitle, timeRange} from './schedule.mjs';
import {$, $$, bindForm, button, confirmPanel, empty, esc, formError, icon, input, notify, opt, panel, pill, rpc, select, submit} from './ui.mjs';

const view = {day: dateISO(), data: null, favorite: '', room: '', range: 'day', density: 'normal', filter: 'all', collapsedRooms: new Set(), loadedWeek: '', loadedDay: '', request: 0, admin: false, renderAdmin: null};
const roomBy = id => view.data?.rooms?.find(item => item.id === id);
const kindLabel = record => kinds[record.kind] ?? '예약';
const attr = (key, value) => `data-${key}="${esc(value)}"`;
const saveKey = suffix => `special-room:${view.data?.installation}:${suffix}`;
function stored(suffix, fallback = '') {
  try { return localStorage.getItem(saveKey(suffix)) || fallback; } catch { return fallback; }
}
function store(suffix, value) {
  try { if (value) localStorage.setItem(saveKey(suffix), value); else localStorage.removeItem(saveKey(suffix)); } catch { /* Booking remains available. */ }
}
function selectRoom(id) {
  view.room = roomBy(id)?.id || '';
  const preference = stored(view.room ? 'room-range' : 'all-range', view.room ? 'week' : 'day');
  view.range = preference === 'week' ? 'week' : 'day';
}
function setRange(range, remember = true) {
  view.range = range === 'week' ? 'week' : 'day';
  if (remember) store(view.room ? 'room-range' : 'all-range', view.range);
}

async function refresh({initial = false, quiet = false} = {}) {
  const generation = ++view.request;
  const week = weekStart(view.day);
  try {
    const data = await rpc('view', {from: week, to: addDays(week, 6)});
    if (generation !== view.request) return;
    const previouslyVisible = view.data?.canSee;
    view.data = data;
    view.loadedWeek = week;
    view.loadedDay = view.day;
    if ((initial || !previouslyVisible) && data.canSee) {
      view.density = stored('density', 'normal');
      view.filter = stored('filter', 'all');
      const wanted = stored('default-room');
      view.favorite = data.rooms.some(room => room.id === wanted) ? wanted : '';
      if (wanted && !view.favorite) store('default-room', '');
      selectRoom(view.favorite);
    }
    if (view.room && !data.rooms?.some(room => room.id === view.room)) selectRoom('');
    if (view.favorite && !roomBy(view.favorite)) { view.favorite = ''; store('default-room', ''); }
    if (view.admin && !data.admin) view.admin = false;
    render();
    if (view.admin && !quiet) await view.renderAdmin?.();
  } catch (error) {
    if (generation !== view.request) return;
    if (view.data && view.loadedWeek !== week) { view.day = view.loadedDay; render(); }
    if (!quiet && view.data) notify(error.message, true);
    if (!view.data) $('#main').innerHTML = `<div class="initial"><h1>${defaultTitle}</h1><p>${esc(error.message)}</p>${button('refresh', '다시 불러오기', {className: 'primary'})}</div>`;
  }
}

function renderHeader() {
  const data = view.data;
  const title = serviceTitle(data.title);
  document.title = title;
  $('#header').innerHTML = `<div class="header-inner">
    <button class="brand" type="button" data-action="home"><span class="brand-mark">${icon('calendar', 22)}</span><span>${esc(title)}</span></button>
    ${data.demo ? '<span class="demo-badge" title="테스트 데이터">데모</span>' : ''}
    <span class="header-date">${icon('clock', 16)} ${dayFull(data.today)}</span>
    <nav aria-label="주 메뉴" class="header-actions">
    ${data.canSee ? `${button('mine', '내 예약', {glyph: 'calendar', className: 'soft'})}${button('available', '빈 특별실 찾기', {glyph: 'search', className: 'primary'})}${button('identity', data.group || '예약자 설정', {glyph: 'user', className: 'identity'})}` : ''}
    ${button(view.admin ? 'leaveAdmin' : 'admin', view.admin ? '시간표' : '관리자', {glyph: view.admin ? 'grid' : 'settings', className: 'admin-link'})}</nav></div>`;
}

function render() {
  if (!view.data) return;
  renderHeader();
  const main = $('#main');
  if (view.admin) {
    if (!$('#admin-shell')) main.innerHTML = '<div id="admin-shell" class="admin-shell"></div>';
    return;
  }
  if (!view.data.canSee) {
    const isWorkspace = view.data.access === 'workspace';
    const failed = new URLSearchParams(location.search).get('workspace') === 'failed';
    main.innerHTML = `<section class="gate"><span class="brand-mark">${icon('lock', 25)}</span><h1>학교 접근 인증</h1><p>${isWorkspace ? '학교 Google Workspace 계정으로 열어 주세요.' : '학교에서 안내받은 공통 접근 코드를 입력해 주세요.'}</p>${failed ? '<p class="form-error">학교 계정과 도메인을 확인해 주세요.</p>' : ''}${isWorkspace ? '<a class="btn primary" href="/api/rpc?oauth=start">학교 Google 계정으로 계속</a>' : button('gate', '공통 접근 코드 입력', {glyph: 'lock', className: 'primary'})}</section>`;
    return;
  }
  const oldScroll = $('.timetable-scroll, .week-scroll');
  const priorScroll = oldScroll?.scrollLeft ?? 0;
  const focused = main.contains(document.activeElement) ? document.activeElement : null;
  const focusAction = focused?.dataset.action;
  const boardKey = [view.room, view.range].join('|');
  const sameBoard = $('.schedule-workspace')?.dataset.boardKey === boardKey;
  main.innerHTML = renderSchedule(view);
  $('.schedule-workspace').dataset.boardKey = boardKey;
  if (sameBoard && priorScroll) {
    const scroller = $('.timetable-scroll, .week-scroll');
    if (scroller) scroller.scrollLeft = priorScroll;
  }
  if (focusAction) {
    const next = $$('[data-action]', main).find(el => el.dataset.action === focusAction && el.dataset.id === focused.dataset.id && el.dataset.date === focused.dataset.date && el.getClientRects().length);
    next?.focus({preventScroll: true});
  }
}

function identityPanel() {
  if (!view.data.group) {
    authPanel('user');
    return;
  }
  panel('예약자 설정', '<div class="stack"><div class="identity-note">' + icon('user', 17) + '<span>현재 사용 주체</span><strong>' + esc(view.data.group) + '</strong></div><p>새 예약은 이 사용 주체로 등록됩니다. 내 예약에서 현재 코드로 등록한 예약을 확인할 수 있습니다.</p><div class="dialog-actions">' +
    button('identity-logout', '이 기기에서 접속 종료') + button('identity-switch', '다른 코드로 전환', {className: 'primary'}) + '</div></div>');
}

function authPanel(role, next) {
  const map = {user: ['개인 접속 코드', '예약할 때 학교에서 발급받은 접속 코드를 입력해 주세요.', 'userLogin'], admin: ['관리자 로그인', '관리자 비밀번호를 입력해 주세요.', 'adminLogin'], gate: ['학교 공통 접근 코드', '학교에서 안내받은 공통 코드를 입력해 주세요.', 'gateLogin']};
  const [title, text, action] = map[role];
  const demo = view.data?.demo ? `<p class="note">데모 ${role === 'admin' ? '비밀번호 demo-admin-2027' : role === 'gate' ? '공통 코드 demo-school-2027' : '접속 코드 123456'}</p>` : '';
  const popup = panel(title, `<form class="stack"><p>${text}</p>${input('code', role === 'admin' ? '비밀번호' : '접속 코드', '', 'password', `required ${role === 'user' ? 'inputmode="numeric" pattern="[0-9]{6,12}" maxlength="12"' : 'maxlength="256"'} autocomplete="${role === 'admin' ? 'current-password' : 'off'}" autofocus`)}${demo}${formError}<div class="dialog-actions">${button('close', '취소')}${submit('확인')}</div></form>`);
  bindForm($('form', popup), async ({code}) => {
    await rpc(action, {code});
    popup.close(); await refresh(); await next?.();
  });
}
async function enterAdmin() {
  if (!view.data?.admin) { authPanel('admin', enterAdmin); return; }
  const {mountAdmin} = await import('./admin.mjs');
  view.admin = true;
  render();
  view.renderAdmin = await mountAdmin({bookingPanel, detailPanel, refresh, today: view.data.today, onSignOut: async () => { view.admin = false; await refresh(); }});
}

function patchDate(date) {
  if (!isDate(date)) return;
  view.day = date;
  if (view.loadedWeek === weekStart(date)) {
    // Cancel a pending request for a different week before reusing loaded data.
    ++view.request;
    view.loadedDay = date;
    render();
  } else {
    render();
    void refresh();
  }
}

function bookingPanel(seed, {admin = false, adminData, done} = {}) {
  if (!admin && !view.data.group) { authPanel('user', () => bookingPanel(seed, {admin, adminData, done})); return; }
  const rooms = admin ? adminData.rooms.filter(item => item.active) : view.data.rooms;
  const old = seed.id ? seed : null;
  const situation = seed.date ?? view.day;
  const start = seed.start ?? 540;
  const end = seed.end ?? 580;
  const roomId = seed.roomId ?? rooms[0]?.id;
  const recordId = crypto.randomUUID();
  const popup = panel(old ? '예약 수정' : '특별실 예약', `<form class="stack">
    <div class="form-grid">${select('roomId', '특별실', rooms.map(room => opt(room.id, room.name, roomId)).join(''), 'required')}${input('date', '이용 날짜', situation, 'date', 'required')}</div>
    <div class="form-grid">${input('start', '시작 시각', minuteText(start), 'time', 'required')}${input('end', '종료 시각', minuteText(end), 'time', 'required')}</div>
    <div class="period-shortcuts">${(view.data.periods || []).filter(slot => slot.kind !== 'break').map(slot => `<button type="button" class="btn small" data-action="period-shortcut" ${attr('start', slot.start)} ${attr('end', slot.end)}>${esc(slot.label)}</button>`).join('')}</div>
    ${admin ? `<div class="form-grid">${select('groupId', '사용 주체', opt('', '선택', '') + adminData.groups.filter(item => item.active).map(item => opt(item.id, item.label, seed.groupId)).join(''), 'required')}${select('kind', '예약 유형', Object.entries(kinds).map(([key, label]) => opt(key, label, seed.kind || 'fixed')).join(''))}</div>` : `<div class="identity-note">${icon('user', 17)} <span>사용 주체</span><strong>${esc(view.data.group)}</strong></div>`}
    ${input('purpose', '이용 목적·수업명', seed.purpose, 'text', 'required maxlength="100" placeholder="예: 체육 수업"')}
    <p class="note">학생이나 교직원의 이름, 연락처 등 개인정보는 입력하지 마세요.</p>
    ${admin && old?.recurring ? select('scope', '반복 예약 수정 범위', opt('one', '이 날짜만', 'one') + opt('future', '이 회차 이후') + opt('all', '전체 회차')) : ''}
    ${formError}<div class="dialog-actions">${button('close', '닫기')}${submit(old ? '변경 저장' : '예약 확정')}</div></form>`, 'booking-dialog');
  bindForm($('form', popup), async fields => {
    try {
      await rpc('save', {...fields, id: old?.id, requestId: recordId, asAdmin: admin});
      popup.close(); notify(old ? '예약을 수정했습니다.' : '예약을 등록했습니다.');
      if (!admin) { view.day = fields.date; await refresh(); } else await done?.();
    } catch (error) { if (error.code === 'CODE_REQUIRED') authPanel('user', () => bookingPanel({...seed, ...fields}, {admin, adminData, done})); else throw error; }
  });
}

function detailPanel(record, options = {}) {
  if (!record) return;
  const editable = record.status === 'active' && (record.owned || options.admin);
  const expiry = record.repeat ? `<dt>반복 기간</dt><dd>${esc(record.repeat.startDate)} ~ ${esc(record.repeat.endDate)}${record.repeat.days.length ? ` · ${record.repeat.days.map(day => days[day]).join(', ')}` : ''}</dd>` : '';
  const popup = panel('예약 상세', `<div class="stack"><div class="detail-lead">${pill(kindLabel(record), record.kind)} <h3>${esc(record.purpose)}</h3></div>
    <dl class="details"><dt>특별실</dt><dd>${esc(record.roomName)}</dd><dt>이용 일시</dt><dd>${esc(record.date)} (${days[weekday(record.date)]}) · ${timeRange(record.start, record.end)}</dd><dt>사용 주체</dt><dd>${esc(record.groupLabel)}</dd>${expiry}</dl>
    ${record.status === 'canceled' ? '<p class="note">취소된 예약입니다.</p>' : !editable ? '<p class="note">변경이 필요한 경우 해당 사용 학급 또는 담당자에게 교내 메신저로 문의해 주세요.</p>' : ''}
    <div class="dialog-actions" id="detail-actions">${button('copy-record', '내용 복사', {glyph: 'copy'})}${editable ? `${button('edit-record', '수정')}${button('cancel-record', '예약 취소', {className: 'danger-soft'})}` : ''}</div></div>`);
  $('#detail-actions', popup).onclick = async event => {
    const action = event.target.closest('button')?.dataset.action;
    if (action === 'copy-record') {
      const periods = (view.data.periods || []).filter(item => item.kind === 'class' && item.start >= record.start && item.end <= record.end);
      const periodLabel = periods.length && periods[0].start === record.start && periods.at(-1).end === record.end ? (periods.length === 1 ? periods[0].label : `${periods[0].label.replace('교시', '')}~${periods.at(-1).label}`) : timeRange(record.start, record.end);
      const text = `【특별실 이용 안내】\n\n특별실: ${record.roomName}\n일시: ${record.date.replaceAll('-', '.')}.(${days[weekday(record.date)]}) ${periodLabel}\n사용 주체: ${record.groupLabel}\n이용 목적: ${record.purpose}`;
      try { await navigator.clipboard.writeText(text); notify('예약 내용을 복사했습니다.'); }
      catch { const copy = panel('예약 내용 복사', `<textarea rows="8" readonly>${esc(text)}</textarea>`); $('textarea', copy).select(); }
    }
    if (action === 'edit-record') bookingPanel(record, options);
    if (action === 'cancel-record') {
      const confirm = panel('예약 취소', `<form class="stack"><p>${esc(record.roomName)} · ${esc(dayFull(record.date))} ${timeRange(record.start, record.end)} 예약을 취소하시겠습니까?</p>${options.admin && record.recurring ? select('scope', '취소 범위', opt('one', '이 날짜만', 'one') + opt('future', '이 회차 이후') + opt('all', '전체 회차')) : ''}${formError}<div class="dialog-actions">${button('close', '닫기')}${submit('예약 취소', 'danger')}</div></form>`);
      bindForm($('form', confirm), async ({scope}) => { await rpc('cancel', {id: record.id, scope, asAdmin: Boolean(options.admin)}); confirm.close(); notify('예약을 취소했습니다.'); if (options.admin) await options.done?.(); else await refresh(); });
    }
  };
}

function availablePanel() {
  const popup = panel('빈 특별실 찾기', `<form class="stack">${input('date', '이용 날짜', view.day, 'date', 'required')}<div class="form-grid">${input('start', '시작 시각', '09:00', 'time', 'required')}${input('end', '종료 시각', '09:40', 'time', 'required')}</div>${select('period', '교시로 선택', opt('', '직접 입력') + view.data.periods.filter(slot => slot.kind !== 'break').map(slot => opt(`${slot.start}|${slot.end}`, slot.label)).join(''))}${formError}<div class="dialog-actions">${submit('빈 특별실 찾기')}</div><div id="availability-result" class="stack"></div></form>`);
  const form = $('form', popup);
  form.elements.period.onchange = () => {
    if (!form.elements.period.value) return;
    const [start, end] = form.elements.period.value.split('|').map(Number);
    form.elements.start.value = minuteText(start); form.elements.end.value = minuteText(end);
  };
  bindForm(form, async fields => {
    const available = await rpc('availability', fields);
    const list = $('#availability-result', popup);
    list.innerHTML = available.length ? available.map(room => `<div class="result-row">${roomIcon(room)}<strong>${esc(room.name)}</strong>${button('result-book', '예약', {attrs: attr('id', room.id)})}</div>`).join('') : empty('선택한 시간에 이용할 수 있는 특별실이 없습니다.');
    list.onclick = event => {
      const target = event.target.closest('[data-action="result-book"]');
      if (!target) return;
      const fromTime = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
      bookingPanel({roomId: target.dataset.id, date: fields.date, start: fromTime(fields.start), end: fromTime(fields.end)});
    };
  });
}

function minePanel() {
  if (!view.data.group) { authPanel('user', minePanel); return; }
  const popup = panel('내 예약', `<form class="stack"><div class="form-grid">${select('past', '예약 구분', opt('false', '예정된 예약', 'false') + opt('true', '지난 예약'))}${select('roomId', '특별실', opt('', '전체 특별실') + view.data.rooms.map(room => opt(room.id, room.name)).join(''))}${input('from', '시작일', '', 'date')}${input('to', '종료일', '', 'date')}</div>${formError}<div class="dialog-actions">${submit('조회')}</div><div id="mine-list" class="stack" aria-live="polite"></div></form>`, 'wide-dialog');
  const form = $('form', popup);
  bindForm(form, async fields => {
    let result;
    try { result = await rpc('mine', {...fields, past: fields.past === 'true'}); }
    catch (error) { if (error.code === 'CODE_REQUIRED') { authPanel('user', minePanel); return; } throw error; }
    const list = $('#mine-list', popup);
    list.innerHTML = result.length ? result.map(record => `<div class="result-row"><div><strong>${esc(record.roomName)} · ${esc(record.purpose)}</strong><small>${dayFull(record.date)} ${timeRange(record.start, record.end)} ${record.status === 'canceled' ? '· 취소됨' : ''}</small></div>${button('mine-detail', '상세', {attrs: attr('id', record.id)})}${button('mine-repeat', '다시 예약', {attrs: attr('id', record.id)})}</div>`).join('') : empty('해당 기간의 예약이 없습니다.');
    list.onclick = event => {
      const target = event.target.closest('button'), record = result.find(item => item.id === target?.dataset.id);
      if (!record) return;
      if (target.dataset.action === 'mine-detail') detailPanel(record);
      if (target.dataset.action === 'mine-repeat') bookingPanel({...record, id: undefined, date: view.day});
    };
  });
  form.requestSubmit();
}

document.addEventListener('click', async event => {
  const target = event.target.closest('[data-action]');
  if (!target || target.disabled) return;
  const {action, id, date, room, start, end} = target.dataset;
  try {
    switch (action) {
      case 'close': $('#dialog').close(); break;
      case 'refresh': await refresh(); break;
      case 'home': case 'leaveAdmin': view.admin = false; if (action === 'home') selectRoom(''); render(); break;
      case 'admin': await enterAdmin(); break;
      case 'gate': authPanel('gate'); break;
      case 'favorite': view.favorite = view.favorite === id ? '' : id; store('default-room', view.favorite); render(); notify(view.favorite ? `${roomBy(view.favorite)?.name}을 기본 화면으로 설정했습니다.` : '기본 특별실 설정을 해제했습니다.'); break;
      case 'room': selectRoom(id); render(); break;
      case 'range': setRange(id); render(); break;
      case 'room-day': selectRoom(id); setRange('day', false); patchDate(date); break;
      case 'expand': if (view.collapsedRooms.has(id)) view.collapsedRooms.delete(id); else view.collapsedRooms.add(id); render(); break;
      case 'day': patchDate(date); break;
      case 'today': patchDate(view.data.today); break;
      case 'previous': case 'next': patchDate(addDays(view.day, (view.range === 'week' ? 7 : 1) * (action === 'previous' ? -1 : 1))); break;
      case 'density': view.density = view.density === 'compact' ? 'normal' : 'compact'; store('density', view.density); render(); break;
      case 'available': availablePanel(); break;
      case 'mine': minePanel(); break;
      case 'identity': identityPanel(); break;
      case 'identity-switch': case 'identity-logout':
        await rpc('logout', {role: 'user'});
        $('#dialog').close();
        await refresh();
        if (action === 'identity-switch') authPanel('user');
        else notify('이 기기에서 예약자 접속을 종료했습니다.');
        break;
      case 'slot': bookingPanel({roomId: room, date, start: Number(start), end: Number(end)}); break;
      case 'detail': detailPanel(view.data.reservations.find(item => item.id === id)); break;
      case 'period-shortcut': {
        const form = target.closest('form');
        const selected = target.getAttribute('aria-pressed') === 'true';
        if (event.shiftKey) { form.elements.start.value = minuteText(Math.min(Number(start), Number(form.elements.start.value.split(':')[0]) * 60 + Number(form.elements.start.value.split(':')[1]))); form.elements.end.value = minuteText(Math.max(Number(end), Number(form.elements.end.value.split(':')[0]) * 60 + Number(form.elements.end.value.split(':')[1]))); }
        else if (!selected) { form.elements.start.value = minuteText(Number(start)); form.elements.end.value = minuteText(Number(end)); }
        $$('.period-shortcuts button', form).forEach(button => button.setAttribute('aria-pressed', String(button === target && !selected)));
        break;
      }
    }
  } catch (error) { notify(error.message, true); }
});
document.addEventListener('change', event => {
  if (event.target.id === 'choose-day') patchDate(event.target.value);
  if (event.target.id === 'schedule-filter') { view.filter = event.target.value; store('filter', view.filter); render(); }
});
let refreshed = Date.now();
function background() {
  if (!document.hidden && !$('#dialog').open && !view.admin && Date.now() - refreshed > 95000) { refreshed = Date.now(); void refresh({quiet: true}); }
}
document.addEventListener('visibilitychange', background);
setInterval(background, 30000);
await refresh({initial: true});

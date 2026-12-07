import {addDays, dateISO, days, kinds, minuteText, overlaps, roomBlock, weekday, weekStart} from '/shared/model.mjs';
import {$, $$, bindForm, button, checked, confirmPanel, empty, esc, formError, icon, input, notify, opt, panel, pill, rpc, select, submit} from './ui.mjs';

const view = {day: dateISO(), data: null, favorite: '', room: '', density: 'normal', range: 'week', filter: 'all', expanded: new Set(), request: 0, admin: false, renderAdmin: null};
const roomIcon = room => `<span class="room-icon tone-${esc(room.icon)}">${icon(room.icon, 20)}</span>`;
const roomImages = {ball: '/assets/rooms/gym.jpg', layers: '/assets/rooms/multipurpose.jpg', spark: '/assets/rooms/future-science.jpg', flask: '/assets/rooms/science.jpg', leaf: '/assets/rooms/etiquette.jpg'};
const roomImage = room => room?.image || roomImages[room?.icon] || '/assets/rooms/default.jpg';
const dayLabel = date => `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`;
const shortDate = date => `${Number(date.slice(5, 7))}.${Number(date.slice(8))}`;
const timeRange = (start, end) => `${minuteText(start)}–${minuteText(end)}`;
const dayFull = date => `${dayLabel(date)} (${days[weekday(date)]})`;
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
function roomHeart(id) {
  const selected = view.favorite === id;
  return `<button type="button" class="heart ${selected ? 'selected' : ''}" data-action="favorite" ${attr('id', id)} aria-pressed="${selected}" aria-label="${esc(roomBy(id)?.name)} 기본 화면 ${selected ? '해제' : '설정'}" title="${selected ? '기본 화면 해제' : '기본 화면 설정'}">${icon('heart', 17)}</button>`;
}

async function refresh({initial = false, quiet = false} = {}) {
  const generation = ++view.request;
  try {
    const week = weekStart(view.day);
    const data = await rpc('view', {from: week, to: addDays(week, 6)});
    if (generation !== view.request) return;
    const previouslyVisible = view.data?.canSee;
    view.data = data;
    if ((initial || !previouslyVisible) && data.canSee) {
      view.density = stored('density', 'normal');
      view.range = stored('range', 'week');
      view.filter = stored('filter', 'all');
      const wanted = stored('default-room');
      view.favorite = data.rooms.some(room => room.id === wanted) ? wanted : '';
      if (wanted && !view.favorite) store('default-room', '');
      view.room = view.favorite;
    }
    if (!data.rooms?.some(room => room.id === view.room)) view.room = '';
    if (view.favorite && !roomBy(view.favorite)) { view.favorite = ''; store('default-room', ''); }
    if (view.admin && !data.admin) view.admin = false;
    render();
    if (view.admin && !quiet) await view.renderAdmin?.();
  } catch (error) {
    if (generation !== view.request) return;
    if (!quiet && view.data) notify(error.message, true);
    if (!view.data) $('#main').innerHTML = `<div class="initial"><h1>우리 학교 특별실 예약 서비스</h1><p>${esc(error.message)}</p>${button('refresh', '다시 불러오기', {className: 'primary'})}</div>`;
  }
}

function renderHeader() {
  const data = view.data;
  const title = data.title === '특별실 예약' ? '우리 학교 특별실 예약 서비스' : data.title;
  document.title = title;
  $('#header').innerHTML = `<div class="header-inner">
    <button class="brand" type="button" data-action="home"><span class="brand-mark">${icon('building', 23)}</span><span>${esc(title)}</span></button>
    ${data.demo ? '<span class="demo-badge" title="테스트 데이터">데모</span>' : ''}
    <span class="header-date">${icon('clock', 16)} ${dayFull(data.today)} · ${minuteText(data.minute)}</span>
    ${data.canSee ? `<button type="button" data-action="identity" class="header-user" aria-label="${esc(data.group || '사용자 확인 필요')}" title="${esc(data.group || '사용자 확인 필요')}">${icon('user', 18)} <span>${esc(data.group || '사용자 확인 필요')}</span></button>` : ''}
    ${view.admin ? button('leaveAdmin', '시간표로 돌아가기', {glyph: 'grid', className: 'admin-link'}) : ''}</div>`;
}

function roomSnapshot(room, date = view.day) {
  const {reservations, periods, policy, calendar, minute, today} = view.data;
  const records = reservations.filter(item => item.roomId === room.id && item.date === date);
  const current = date === today ? records.find(item => item.start <= minute && item.end > minute) : null;
  const restriction = date === today ? roomBlock(room, date, minute, minute + 1, {policy}, calendar) : '';
  const candidates = periods.filter(slot => slot.kind !== 'break' && (date !== today || slot.end > minute));
  const free = candidates.filter(slot => !roomBlock(room, date, slot.start, slot.end, {policy}, calendar) && !records.some(item => overlaps(item, slot)));
  const next = free[0];
  return {records, free, next, state: restriction ? 'restricted' : current ? 'busy' : free.length ? 'open' : 'closed', label: restriction ? '이용 제한' : current ? '사용 중' : free.length ? '이용 가능' : '운영시간 외'};
}
function statusIcon(state) { return state === 'open' ? 'check' : state === 'busy' ? 'clock' : state === 'restricted' ? 'ban' : 'lock'; }
function calendarMarkup() {
  const selected = new Date(`${view.day}T12:00:00`);
  const year = selected.getFullYear(), month = selected.getMonth();
  const first = new Date(year, month, 1, 12), startOffset = first.getDay();
  const cells = Array.from({length: 42}, (_, index) => new Date(year, month, index - startOffset + 1, 12));
  return `<section class="calendar-panel"><div class="panel-heading"><div><span class="eyebrow">월간 달력</span><h2>${year}년 ${month + 1}월</h2></div><div class="button-row">${button('monthPrevious', '', {glyph: 'left', attrs: 'aria-label="이전 달"'})}${button('today', '오늘', {className: 'small'})}${button('monthNext', '', {glyph: 'right', attrs: 'aria-label="다음 달"'})}</div></div><div class="month-weekdays">${['일','월','화','수','목','금','토'].map(day => `<span>${day}</span>`).join('')}</div><div class="month-grid">${cells.map(date => {
    const value = dateISO(date.getTime()), outside = date.getMonth() !== month, today = value === view.data.today, chosen = value === view.day;
    const events = view.data.calendar.filter(item => item.start <= value && item.end >= value);
    return `<button type="button" data-action="day" data-date="${value}" class="month-day ${outside ? 'outside' : ''} ${today ? 'today' : ''} ${chosen ? 'selected' : ''}" aria-label="${dayFull(value)}${events[0] ? ` ${esc(events[0].label)}` : ''}"><span>${date.getDate()}</span>${events.length ? `<i title="${esc(events.map(item => item.label).join(', '))}"></i>` : ''}</button>`;
  }).join('')}</div></section>`;
}
function dailyOverview(rooms) {
  const rows = view.data.periods.filter(slot => slot.kind !== 'break');
  return `<section class="daily-panel"><div class="panel-heading"><div><span class="eyebrow">날짜별 전체 현황</span><h2>${dayFull(view.day)}</h2></div></div><div class="daily-room-list">${rooms.map(room => {
    const records = view.data.reservations.filter(item => item.roomId === room.id && item.date === view.day);
    const expanded = view.expanded.has(`daily-${room.id}`);
    return `<article class="daily-room"><button type="button" class="daily-room-heading" data-action="dailyExpand" data-id="${esc(room.id)}" aria-expanded="${expanded}">${roomIcon(room)}<strong>${esc(room.name)}</strong><span>${records.length}건</span>${icon(expanded ? 'down' : 'right', 16)}</button><div class="mini-timeline">${rows.map(slot => {
      const record = records.find(item => overlaps(item, slot));
      const restriction = roomBlock(room, view.day, slot.start, slot.end, {policy: view.data.policy}, view.data.calendar);
      return `<button type="button" class="${record?.kind || (restriction ? 'blocked' : 'free')}" data-action="${record ? 'detail' : restriction ? '' : 'slot'}" ${record ? attr('id', record.id) : slotAttrs(room, view.day, slot)} ${restriction ? 'disabled' : ''} aria-label="${esc(room.name)} ${esc(slot.label)} ${record ? kindLabel(record) : restriction || '예약 가능'}"><span>${record ? icon(record.kind === 'fixed' ? 'pin' : record.kind === 'event' ? 'flag' : record.kind === 'after' ? 'sun' : 'calendar', 11) : restriction ? icon('ban', 11) : '+'}</span></button>`;
    }).join('')}</div>${expanded ? `<div class="daily-detail">${records.length ? records.map(record => reservationButton(record, true)).join('') : '<p>예약된 일정이 없습니다. 빈 시간대를 선택해 바로 예약할 수 있습니다.</p>'}</div>` : ''}</article>`;
  }).join('')}</div></section>`;
}
function dockMarkup() {
  return `<nav class="action-dock" aria-label="빠른 기능">${button('quickBook', '특별실 예약하기', {glyph: 'plus', className: 'dock-primary'})}${button('mine', '내 예약 확인', {glyph: 'calendar'})}${button('available', '빈 특별실 찾기', {glyph: 'search'})}${button('nextPeriod', '다음 교시 빈 특별실', {glyph: 'clock'})}${button('identity', '사용자 확인·전환', {glyph: 'swap'})}${button('admin', '관리자 모드', {glyph: 'settings', className: 'dock-admin'})}</nav>`;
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
  const priorScroll = $('.timetable-scroll')?.scrollLeft ?? 0;
  if (window.matchMedia('(max-width: 850px)').matches) view.range = 'day';
  const {rooms, today, reservations, periods, minute} = view.data;
  const currentRoom = roomBy(view.room);
  const livePeriod = periods.find(item => item.start <= minute && item.end > minute);
  const snapshots = rooms.map(room => [room, roomSnapshot(room, today)]);
  const openRooms = snapshots.filter(([, value]) => value.state === 'open');
  const busyRooms = snapshots.filter(([, value]) => value.state === 'busy');
  const restrictedRooms = snapshots.filter(([, value]) => value.state === 'restricted');
  const mineToday = reservations.filter(item => item.date === today && item.owned).length;
  const start = weekStart(view.day);
  const rangeLabel = `${dayLabel(start)}~${dayLabel(addDays(start, 6))}`;
  main.innerHTML = `<div class="spatial-workspace">
    <section class="operations-bar" aria-label="학교 공간 운영 현황"><div class="operations-date"><span>${dayFull(today)}</span><strong>${minuteText(minute)}${livePeriod ? ` · ${esc(livePeriod.label)}` : ''}</strong></div><span><i class="status-dot total"></i>전체 <strong>${rooms.length}실</strong></span><span><i class="status-dot open"></i>이용 가능 <strong>${openRooms.length}실</strong></span><span><i class="status-dot busy"></i>사용 중 <strong>${busyRooms.length}실</strong></span><span><i class="status-dot mine"></i>오늘 내 예약 <strong>${mineToday}건</strong></span>${restrictedRooms.length ? `<span><i class="status-dot restricted"></i>이용 제한 <strong>${restrictedRooms.length}실</strong></span>` : ''}</section>
    <div class="dashboard-grid"><div class="dashboard-main">
      <section class="space-gallery-section"><div class="section-title"><div><span class="eyebrow">Space Gallery</span><h1>특별실 선택</h1></div>${button('room', '전체 특별실 보기', {glyph: 'grid', className: view.room ? '' : 'soft-selected', attrs: 'data-id=""'})}</div><div class="space-gallery">${rooms.map(room => {
        const state = roomSnapshot(room), selected = room.id === view.room;
        return `<article class="space-card ${selected ? 'selected' : ''}"><button type="button" class="space-card-main" data-action="room" data-id="${esc(room.id)}" aria-pressed="${selected}"><img src="${esc(roomImage(room))}" alt="" loading="lazy"><span class="space-card-shade"></span><span class="space-card-copy">${roomIcon(room)}<strong>${esc(room.name)}</strong><small class="room-state ${state.state}">${icon(statusIcon(state.state), 13)} ${state.label}</small><span>${state.free.length}개 시간대 이용 가능${state.next ? ` · 다음 ${esc(state.next.label)}` : ''}</span></span></button>${roomHeart(room.id)}</article>`;
      }).join('')}</div></section>
      <section class="board ${view.density === 'compact' ? 'compact' : ''}" aria-label="특별실 시간표"><div class="section-title schedule-heading"><div><span class="eyebrow">Weekly Schedule</span><h2>${esc(currentRoom?.name || '전체 특별실')} 시간표</h2>${currentRoom?.description ? `<p>${esc(currentRoom.description)}</p>` : ''}</div><div class="segmented"><button type="button" data-action="range" data-id="day" class="${view.range === 'day' ? 'active' : ''}">일간</button><button type="button" data-action="range" data-id="week" class="${view.range === 'week' ? 'active' : ''}">주간</button></div></div>
        <div class="board-tools"><div class="date-control">${button('previous', '', {glyph: 'left', attrs: `aria-label="이전 ${view.range === 'week' ? '주' : '날짜'}"`})}<label class="date-picker">${icon('calendar', 19)}<strong>${view.range === 'week' ? rangeLabel : dayFull(view.day)}</strong><input id="choose-day" type="date" value="${view.day}" aria-label="날짜 직접 선택"></label>${button('next', '', {glyph: 'right', attrs: `aria-label="다음 ${view.range === 'week' ? '주' : '날짜'}"`})}${button('today', view.range === 'week' ? '이번 주' : '오늘', {className: 'today-btn'})}${button('calendar', '달력', {glyph: 'calendar', className: 'mobile-calendar-button'})}</div><div class="schedule-options"><label class="filter-control">${icon('list', 17)}<select id="schedule-filter" aria-label="시간표 표시 방식">${opt('all', '모든 일정', view.filter)}${opt('muted', '빈 시간 강조', view.filter)}${opt('free', '빈 시간만 보기', view.filter)}</select></label>${button('density', view.density === 'compact' ? '상세 보기' : '간략 보기', {glyph: view.density === 'compact' ? 'list' : 'grid', className: 'density-btn'})}</div></div>
        ${view.range === 'week' ? `<div class="date-strip" aria-label="이번 주 날짜 선택">${Array.from({length: 5}, (_, index) => { const date = addDays(start, index); return `<button data-action="day" data-date="${date}" type="button" class="date-tile ${date === view.day ? 'active' : ''} ${date === today ? 'today' : ''}"><span>${days[weekday(date)]}</span><strong>${shortDate(date)}</strong>${date === today ? '<i></i>' : ''}</button>`; }).join('')}</div>` : ''}
        ${rooms.length ? timetable(currentRoom) : empty('아직 등록된 특별실이 없습니다. 관리자 화면에서 특별실을 추가해 주세요.')}
        <div class="legend"><span><i class="legend-key free"></i>${icon('plus', 12)} 예약 가능</span>${Object.entries(kinds).map(([type, label]) => `<span><i class="legend-key ${type}"></i>${icon(type === 'fixed' ? 'pin' : type === 'event' ? 'flag' : type === 'after' ? 'sun' : 'calendar', 12)}${label}</span>`).join('')}<span><i class="legend-key blocked"></i>${icon('ban', 12)} 이용 제한</span></div></section>
    </div><aside class="dashboard-side">${calendarMarkup()}${dailyOverview(rooms)}</aside></div>${dockMarkup()}</div>`;
  if ($('.timetable-scroll')) $('.timetable-scroll').scrollLeft = priorScroll;
}

function tableRows(records) {
  const slots = [...view.data.periods];
  const original = [...slots];
  for (const record of records) {
    if (!original.some(slot => overlaps(slot, record)) && !slots.some(slot => slot.start === record.start && slot.end === record.end)) {
      slots.push({start: record.start, end: record.end, label: '개별 시간', kind: record.start >= 880 ? 'after' : 'class'});
    }
  }
  return slots.sort((a, b) => a.start - b.start || a.end - b.end);
}
function timetable(currentRoom) {
  const {rooms, reservations, today, calendar, policy} = view.data;
  const week = weekStart(view.day);
  const weekDays = Array.from({length: 7}, (_, index) => addDays(week, index));
  // The primary school timetable is intentionally Monday–Friday. Keep a selected
  // weekend visible only when the user explicitly navigates to that date.
  const visibleDays = weekDays.filter((date, i) => i < 5 || view.day === date);
  const columns = view.range === 'day'
    ? (currentRoom ? [{room: currentRoom, date: view.day}] : rooms.map(room => ({room, date: view.day})))
    : (currentRoom ? visibleDays.map(date => ({room: currentRoom, date})) : visibleDays.flatMap(date => rooms.map(room => ({room, date}))));
  const records = reservations.filter(item => columns.some(col => col.room.id === item.roomId && col.date === item.date));
  const slots = tableRows(records);
  const groups = columns.map(col => records.filter(item => item.roomId === col.room.id && item.date === col.date));
  const coverage = columns.map(() => new Set());
  const legend = view.filter === 'muted' ? 'muted' : '';
  const desktop = `<div class="timetable-scroll"><table class="timetable ${legend}"><thead><tr><th scope="col" class="slot-head">${icon('clock', 15)} <span>시간대</span></th>
    ${columns.map(({room, date}) => `<th scope="col" class="${date === today ? 'selected-day' : ''}">${currentRoom ? `<span class="column-date">${days[weekday(date)]}요일 <small>${shortDate(date)}</small></span>` : `<button type="button" class="heading-room" data-action="room" ${attr('id', room.id)}><span class="column-day">${view.range === 'week' ? `${days[weekday(date)]} · ${shortDate(date)}` : ''}</span>${roomIcon(room)}<span>${esc(room.name)}</span></button>`}</th>`).join('')}</tr></thead><tbody>
    ${slots.map((slot, index) => { const afterBoundary = slot.kind === 'after' && slots[index - 1]?.kind !== 'after';
      return `<tr class="${afterBoundary ? 'after-divider' : ''} ${slot.kind === 'break' ? 'break-row' : ''}"><th scope="row" class="slot-head ${view.day === today && slot.start <= view.data.minute && slot.end > view.data.minute ? 'now-slot' : ''}"><strong>${esc(slot.label)}</strong><small>${timeRange(slot.start, slot.end)}</small></th>
      ${columns.map(({room, date}, column) => {
        if (coverage[column].has(index)) return '';
        const hits = groups[column].filter(item => overlaps(item, slot));
        if (hits.length) {
          let span = 1;
          if (hits.length === 1) {
            while (slots[index + span] && overlaps(hits[0], slots[index + span]) && !groups[column].some(item => item.id !== hits[0].id && overlaps(item, slots[index + span]))) {
              coverage[column].add(index + span++);
            }
          }
          return `<td rowspan="${span}" class="occupied" ${view.filter === 'free' ? 'data-hidden-booking="true"' : ''}>${hits.map(item => reservationButton(item, span > 1)).join('')}</td>`;
        }
        return `<td>${slotButton(room, date, slot, roomBlock(room, date, slot.start, slot.end, {policy}, calendar))}</td>`;
      }).join('')}</tr>`;
    }).join('')}</tbody></table></div>`;
  const mobileRooms = currentRoom ? [currentRoom] : rooms;
  const mobile = `<div class="mobile-timetable">${mobileRooms.map(room => {
    const rows = slots.filter(slot => slot.kind !== 'break');
    const current = reservations.filter(item => item.roomId === room.id && item.date === view.day);
    const availability = rows.filter(slot => !slotStatus(view.day, slot, roomBlock(room, view.day, slot.start, slot.end, {policy}, calendar)) && !current.some(record => overlaps(record, slot))).length;
    const expanded = currentRoom || view.expanded.has(room.id);
    const seen = new Set();
    return `<article class="mobile-room"><div class="mobile-room-cover"><img src="${esc(roomImage(room))}" alt="" loading="lazy"><span>${roomIcon(room)}<strong>${esc(room.name)}</strong></span></div><div class="mobile-room-top"><button class="mobile-room-label" data-action="expand" ${attr('id', room.id)} aria-expanded="${Boolean(expanded)}" type="button"><span><strong>${availability}개 시간대 이용 가능</strong><small>${dayFull(view.day)} 일정 ${current.length}건</small></span>${icon(expanded ? 'down' : 'right', 17)}</button>${roomHeart(room.id)}</div>
    <div class="mini-timeline" aria-label="시간대별 예약 현황">${rows.map(slot => { const record = current.find(item => overlaps(item, slot)); const block = slotStatus(view.day, slot, roomBlock(room, view.day, slot.start, slot.end, {policy}, calendar)); return `<button type="button" data-action="${record ? 'detail' : 'slot'}" ${record ? attr('id', record.id) : slotAttrs(room, view.day, slot)} ${!record && block ? 'disabled' : ''} class="${record?.kind || (block ? 'blocked' : 'free')}" aria-label="${esc(slot.label)} ${record ? kindLabel(record) : esc(block || '예약 가능')}"><span>${esc(slot.label.replace('교시', '').replace('방과후 ', '방'))}</span></button>`; }).join('')}</div>
    ${expanded ? `<div class="mobile-hours">${slots.map(slot => {
      const hits = current.filter(item => overlaps(item, slot));
      if (hits.length) {
        const first = hits.filter(item => !seen.has(item.id));
        hits.forEach(item => seen.add(item.id));
        return view.filter === 'free' ? '' : first.map(item => `<div class="mobile-slot"><span>${timeRange(item.start, item.end)}</span>${reservationButton(item, true)}</div>`).join('');
      }
      return `<div class="mobile-slot"><span><strong>${esc(slot.label)}</strong>${timeRange(slot.start, slot.end)}</span>${slotButton(room, view.day, slot, roomBlock(room, view.day, slot.start, slot.end, {policy}, calendar))}</div>`;
    }).join('')}${!currentRoom ? button('room', '주간 시간표', {glyph: 'arrow', attrs: attr('id', room.id), className: 'mobile-detail-link'}) : ''}</div>` : ''}</article>`;
  }).join('')}</div>`;
  const overview = !currentRoom && view.range === 'week' ? `<div class="timetable-scroll"><table class="timetable week-overview"><thead><tr><th class="slot-head">시간대</th>${visibleDays.map(date=>`<th class="${date===today?'selected-day':''}">${days[weekday(date)]} · ${shortDate(date)}</th>`).join('')}</tr></thead><tbody>${slots.map(slot=>`<tr><th class="slot-head"><strong>${esc(slot.label)}</strong><small>${timeRange(slot.start,slot.end)}</small></th>${visibleDays.map(date=>`<td>${rooms.map(room=>{const hits=reservations.filter(item=>item.roomId===room.id&&item.date===date&&overlaps(item,slot));return `<div class="week-room-slot"><button type="button" class="week-room-name" data-action="room" data-id="${esc(room.id)}">${esc(room.name)}</button>${hits.length?hits.map(item=>reservationButton(item)).join(''):slotButton(room,date,slot,roomBlock(room,date,slot.start,slot.end,{policy},calendar))}</div>`;}).join('')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : desktop;
  return overview + mobile;
}
function slotAttrs(room, date, slot) { return `${attr('room', room.id)} ${attr('date', date)} ${attr('start', slot.start)} ${attr('end', slot.end)}`; }
function slotStatus(date, slot, restriction) {
  const past = date < view.data.today || (date === view.data.today && slot.start < view.data.minute);
  return restriction || (past ? '지난 시간' : !view.data.userBooking || date > addDays(view.data.today, view.data.policy.advance) ? '예약 제한' : date === view.data.today && !view.data.policy.sameDay ? '당일 예약 제한' : '');
}
function slotButton(room, date, slot, restriction) {
  const unavailable = slotStatus(date, slot, restriction);
  if (unavailable) return `<span class="slot-unavailable ${restriction ? 'restricted' : ''}" title="${esc(unavailable)}">${restriction ? icon('lock', 13) : ''}<span>${esc(restriction ? '이용 제한' : unavailable)}</span></span>`;
  return `<button type="button" class="slot-free" data-action="slot" ${slotAttrs(room, date, slot)} aria-label="${esc(room.name)} ${esc(slot.label)} 예약">${icon('plus', 14)} <span>예약 가능</span></button>`;
}
function reservationButton(record, showPurpose = false) {
  const glyph = record.kind === 'fixed' ? 'pin' : record.kind === 'event' ? 'flag' : record.kind === 'after' ? 'sun' : 'calendar';
  return `<button type="button" class="booking ${esc(record.kind)} ${record.owned ? 'owned' : ''}" data-action="detail" ${attr('id', record.id)}>
    <span class="booking-label">${icon(glyph, 12)}<strong>${esc(record.groupLabel)}</strong>${record.owned ? '<em>내 예약</em>' : record.locked ? icon('lock', 12) : ''}</span><small>${esc(showPurpose ? record.purpose : record.kind === 'after' ? `${record.purpose} · ${timeRange(record.start, record.end)}` : record.purpose)}</small>
    ${showPurpose || record.kind === 'after' ? `<small class="booking-time">${timeRange(record.start, record.end)}</small>` : ''}</button>`;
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
  if (!/^20\d\d-\d\d-\d\d$/.test(date)) return;
  const prior = weekStart(view.day);
  view.day = date;
  if (prior === weekStart(date)) render(); else void refresh();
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
    ${admin ? `<div class="form-grid">${select('groupId', '사용자', opt('__admin__', '관리자', seed.groupId || '__admin__') + adminData.groups.filter(item => item.active).map(item => opt(item.id, item.label, seed.groupId)).join(''), 'required')}${select('kind', '예약 유형', Object.entries(kinds).map(([key, label]) => opt(key, label, seed.kind || 'fixed')).join(''))}</div>` : `<div class="identity-note">${icon('user', 17)} <span>사용자</span><strong>${esc(view.data.group)}</strong></div>`}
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
    <dl class="details"><dt>특별실</dt><dd>${esc(record.roomName)}</dd><dt>이용 일시</dt><dd>${esc(record.date)} (${days[weekday(record.date)]}) · ${timeRange(record.start, record.end)}</dd><dt>사용자</dt><dd>${esc(record.groupLabel)}</dd>${expiry}</dl>
    ${record.status === 'canceled' ? '<p class="note">취소된 예약입니다.</p>' : !editable ? '<p class="note">변경이 필요한 경우 해당 사용 학급 또는 담당자에게 교내 메신저로 문의해 주세요.</p>' : ''}
    <div class="dialog-actions" id="detail-actions">${button('copy-record', '내용 복사', {glyph: 'copy'})}${editable ? `${button('edit-record', '수정')}${button('cancel-record', '예약 취소', {className: 'danger-soft'})}` : ''}</div></div>`);
  $('#detail-actions', popup).onclick = async event => {
    const action = event.target.closest('button')?.dataset.action;
    if (action === 'copy-record') {
      const periods = (view.data.periods || []).filter(item => item.kind === 'class' && item.start >= record.start && item.end <= record.end);
      const periodLabel = periods.length && periods[0].start === record.start && periods.at(-1).end === record.end ? (periods.length === 1 ? periods[0].label : `${periods[0].label.replace('교시', '')}~${periods.at(-1).label}`) : timeRange(record.start, record.end);
      const text = `【특별실 이용 안내】\n\n특별실: ${record.roomName}\n일시: ${record.date.replaceAll('-', '.')}.(${days[weekday(record.date)]}) ${periodLabel}\n사용자: ${record.groupLabel}\n이용 목적: ${record.purpose}`;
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

function nextPeriodPanel() {
  const {periods, rooms, today, minute, reservations, calendar, policy} = view.data;
  const next = periods.filter(item => item.kind !== 'break' && item.start > minute).sort((a, b) => a.start - b.start)[0];
  if (!next) { notify('오늘 남은 운영 교시가 없습니다.'); return; }
  const available = rooms.filter(room => !roomBlock(room, today, next.start, next.end, {policy}, calendar) && !reservations.some(item => item.roomId === room.id && item.date === today && overlaps(item, next)));
  panel('다음 교시 빈 특별실', `<div class="next-period-lead">${icon('clock', 20)}<div><strong>${esc(next.label)}</strong><span>${timeRange(next.start, next.end)}</span></div></div><div class="stack">${available.length ? available.map(room => `<div class="result-row"><img class="result-room-image" src="${esc(roomImage(room))}" alt="">${roomIcon(room)}<strong>${esc(room.name)}</strong>${button('nextBook', '바로 예약', {attrs: `${attr('room', room.id)} ${attr('date', today)} ${attr('start', next.start)} ${attr('end', next.end)}`, className: 'primary small'})}</div>`).join('') : empty('다음 교시에 이용 가능한 특별실이 없습니다.')}</div>`);
}

document.addEventListener('click', async event => {
  const target = event.target.closest('[data-action]');
  if (!target || target.disabled) return;
  const {action, id, date, room, start, end} = target.dataset;
  try {
    switch (action) {
      case 'close': $('#dialog').close(); break;
      case 'refresh': await refresh(); break;
      case 'home': case 'leaveAdmin': view.admin = false; if (action === 'home') view.room = ''; render(); break;
      case 'admin': await enterAdmin(); break;
      case 'gate': authPanel('gate'); break;
      case 'favorite': view.favorite = view.favorite === id ? '' : id; store('default-room', view.favorite); render(); notify(view.favorite ? `${roomBy(view.favorite)?.name}을 기본 화면으로 설정했습니다.` : '기본 특별실 설정을 해제했습니다.'); break;
      case 'room': view.room = id || ''; render(); break;
      case 'expand': if (!view.room) { if (view.expanded.has(id)) view.expanded.delete(id); else view.expanded.add(id); render(); } break;
      case 'dailyExpand': { const key = `daily-${id}`; if (view.expanded.has(key)) view.expanded.delete(key); else view.expanded.add(key); render(); break; }
      case 'day': patchDate(date); if (target.closest('dialog')) $('#dialog').close(); break;
      case 'today': patchDate(view.data.today); break;
      case 'previous': case 'next': patchDate(addDays(view.day, (view.range === 'week' ? 7 : 1) * (action === 'previous' ? -1 : 1))); break;
      case 'monthPrevious': case 'monthNext': { const current = new Date(`${view.day}T12:00:00`); current.setMonth(current.getMonth() + (action === 'monthNext' ? 1 : -1), 1); patchDate(dateISO(current.getTime())); break; }
      case 'range': view.range = id === 'day' ? 'day' : 'week'; store('range', view.range); render(); break;
      case 'density': view.density = view.density === 'compact' ? 'normal' : 'compact'; store('density', view.density); render(); break;
      case 'quickBook': { const room = roomBy(view.room); const next = room ? roomSnapshot(room).next : null; if (room && next) bookingPanel({roomId: room.id, date: view.day, start: next.start, end: next.end}); else availablePanel(); break; }
      case 'available': availablePanel(); break;
      case 'mine': minePanel(); break;
      case 'nextPeriod': nextPeriodPanel(); break;
      case 'calendar': panel('월간 달력', calendarMarkup(), 'calendar-dialog'); break;
      case 'identity': if (!view.data.group) authPanel('user'); else confirmPanel('사용자 전환', `현재 사용자 ‘${view.data.group}’에서 로그아웃하고 다른 접속 코드를 입력합니다.`, '', async () => { await rpc('logout', {role: 'user'}); $('#dialog').close(); await refresh(); authPanel('user'); }); break;
      case 'nextBook': $('#dialog').close(); bookingPanel({roomId: room, date, start: Number(start), end: Number(end)}); break;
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
window.matchMedia('(max-width: 850px)').addEventListener('change', () => { if (view.data && !view.admin) render(); });
await refresh({initial: true});

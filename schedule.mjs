import {addDays, days, kinds, minuteText, overlaps, roomBlock, weekday, weekStart} from '/shared/model.mjs';
import {button, empty, esc, icon, opt} from './ui.mjs';

export const defaultTitle = '우리 학교 특별실 예약 서비스';
export function serviceTitle(title) {
  return title && title !== '특별실 예약' ? title : defaultTitle;
}
export const dayLabel = date => Number(date.slice(5, 7)) + '월 ' + Number(date.slice(8)) + '일';
export const dayFull = date => dayLabel(date) + ' (' + days[weekday(date)] + ')';
export const timeRange = (start, end) => minuteText(start) + '–' + minuteText(end);
const shortDate = date => Number(date.slice(5, 7)) + '.' + Number(date.slice(8));
const attr = (key, value) => 'data-' + key + '="' + esc(value) + '"';
const active = value => 'aria-pressed="' + Boolean(value) + '"';
const kindLabel = record => kinds[record.kind] ?? '예약';

export function roomIcon(room) {
  return '<span class="room-icon tone-' + esc(room.icon) + '">' + icon(room.icon, 19) + '</span>';
}
function heart(room, favorite) {
  const selected = favorite === room.id;
  const label = selected ? '기본 화면 해제' : '기본 화면 설정';
  return '<button type="button" class="heart ' + (selected ? 'selected' : '') + '" data-action="favorite" ' + attr('id', room.id) + ' ' + active(selected) + ' aria-label="' + esc(room.name + ' ' + label) + '" title="' + label + '">' + icon('heart', 17) + '</button>';
}
function slotsFor(periods, records) {
  const slots = [...periods];
  const seen = new Set();
  for (const record of records) {
    const key = record.start + ':' + record.end;
    if (seen.has(key) || periods.some(slot => overlaps(slot, record))) continue;
    seen.add(key);
    slots.push({start: record.start, end: record.end, label: '개별 시간', kind: 'custom'});
  }
  return slots.sort((a, b) => a.start - b.start || a.end - b.end);
}

function slotStatus(data, room, date, slot) {
  const restriction = roomBlock(room, date, slot.start, slot.end, {policy: data.policy}, data.calendar);
  if (restriction) return {label: '이용 제한', reason: restriction, restricted: true};
  const past = date < data.today || (date === data.today && slot.start < data.minute);
  if (past) return {label: '지난 시간'};
  if (!data.userBooking || date > addDays(data.today, data.policy.advance)) return {label: '예약 제한', restricted: true};
  if (date === data.today && !data.policy.sameDay) return {label: '당일 예약 제한', restricted: true};
  return null;
}
function slotButton(data, room, date, slot) {
  const blocked = slotStatus(data, room, date, slot);
  if (blocked) return '<span class="slot-unavailable ' + (blocked.restricted ? 'restricted' : '') + '" title="' + esc(blocked.reason || blocked.label) + '">' + (blocked.restricted ? icon('lock', 13) : '') + '<span>' + blocked.label + '</span></span>';
  return '<button type="button" class="slot-free" data-action="slot" ' + attr('room', room.id) + ' ' + attr('date', date) + ' ' + attr('start', slot.start) + ' ' + attr('end', slot.end) +
    ' aria-label="' + esc(room.name + ' ' + dayFull(date) + ' ' + slot.label + ' 예약') + '">' + icon('plus', 14) + '<span>예약 가능</span></button>';
}
function reservationButton(record, options = {}) {
  const {compact = false, withTime = false, withType = false} = options;
  const title = record.purpose || record.groupLabel || kindLabel(record);
  const group = record.groupLabel && record.groupLabel !== title ? '<small class="booking-group">' + esc(record.groupLabel) + '</small>' : '';
  const badge = record.owned ? '<em>내 예약</em>' : record.locked ? icon('lock', 11) : '';
  return '<button type="button" class="booking ' + esc(record.kind) + (compact ? ' booking-mini' : '') + (record.owned ? ' owned' : '') + '" data-action="detail" ' + attr('id', record.id) +
    ' title="' + esc([kindLabel(record), title, timeRange(record.start, record.end), record.groupLabel].filter(Boolean).join(' · ')) + '">' +
    (withTime ? '<time class="booking-time">' + timeRange(record.start, record.end) + '</time>' : '') +
    '<span class="booking-label"><strong>' + esc(title) + '</strong>' + badge + '</span>' +
    (withType ? '<span class="booking-meta"><span>' + esc(kindLabel(record)) + '</span>' + group + '</span>' : group) + '</button>';
}
function hiddenBooking(records) {
  return '<span class="slot-unavailable reserved">' + icon('lock', 12) + '<span>예약됨' + (records.length > 1 ? ' ' + records.length + '건' : '') + '</span></span>';
}
function leg() {
  const items = [['free', '예약 가능'], ...Object.entries(kinds), ['blocked', '이용 제한']];
  return '<div class="legend" aria-label="예약 상태">' + items.map(([type, label]) => '<span><i class="legend-key ' + type + '" aria-hidden="true"></i>' + esc(label) + '</span>').join('') + '</div>';
}
function roomsNav(rooms, currentRoom, favorite) {
  return '<aside class="room-pane"><div class="room-pane-head"><strong>특별실</strong><span>' + rooms.length + '실</span></div><nav class="room-nav" aria-label="특별실 탭">' +
    '<button type="button" class="room-tab all-tab ' + (currentRoom ? '' : 'active') + '" data-action="room" data-id="" ' + active(!currentRoom) + '>' + icon('grid', 17) + '<span>전체 특별실</span></button>' +
    rooms.map(room => '<div class="room-tab-group ' + (currentRoom?.id === room.id ? 'active' : '') + '"><button type="button" class="room-tab" data-action="room" ' + attr('id', room.id) + ' ' + active(currentRoom?.id === room.id) + '>' +
      roomIcon(room) + '<span>' + esc(room.name) + '</span></button>' + heart(room, favorite) + '</div>').join('') + '</nav></aside>';
}

function daySlots(data, room, date, records, filter) {
  const slots = slotsFor(data.periods, records);
  const seen = new Set();
  return slots.map(slot => {
    const hits = records.filter(record => overlaps(record, slot));
    if (hits.length) {
      const first = hits.filter(record => !seen.has(record.id));
      hits.forEach(record => seen.add(record.id));
      return first.map(record => '<div class="mobile-slot ' + (slot.kind === 'after' ? 'after-slot' : '') + '"><span class="slot-clock"><strong>' + esc(slot.label) + '</strong><small>' + timeRange(record.start, record.end) + '</small></span>' +
        (filter === 'free' ? hiddenBooking([record]) : reservationButton(record, {withType: true})) + '</div>').join('');
    }
    return '<div class="mobile-slot ' + (slot.kind === 'after' ? 'after-slot' : '') + '"><span class="slot-clock"><strong>' + esc(slot.label) + '</strong><small>' + timeRange(slot.start, slot.end) + '</small></span>' + slotButton(data, room, date, slot) + '</div>';
  }).join('');
}
function availableCount(data, room, date, records) {
  return data.periods.filter(slot => slot.kind !== 'break' && !slotStatus(data, room, date, slot) && !records.some(record => overlaps(record, slot))).length;
}
function roomSection(view, room, records) {
  const expanded = !view.collapsedRooms.has(room.id);
  const count = availableCount(view.data, room, view.day, records);
  return '<article class="mobile-room"><button class="mobile-room-label" data-action="expand" ' + attr('id', room.id) + ' aria-expanded="' + expanded + '" type="button">' +
    roomIcon(room) + '<span><strong>' + esc(room.name) + '</strong><small>' + records.length + '건 예약 · ' + count + '개 예약 가능</small></span>' +
    icon(expanded ? 'down' : 'right', 16) + '</button>' +
    (expanded ? '<div class="mobile-hours">' + daySlots(view.data, room, view.day, records, view.filter) + '</div>' : '') + '</article>';
}

function timetable(data, cols, week, filter, getRecords) {
  const grouped = cols.map(({room, date}) => getRecords(room.id, date));
  const slots = slotsFor(data.periods, grouped.flat());
  const coverage = cols.map(() => new Set());
  const rendered = cols.map(() => new Set());
  const columnHeads = cols.map(({room, date}) => '<th scope="col" class="' + (week && date === data.today ? 'selected-day' : '') + '">' + (week
    ? '<span class="column-date">' + days[weekday(date)] + '요일 <small>' + shortDate(date) + '</small></span>'
    : '<button type="button" class="heading-room" data-action="room" ' + attr('id', room.id) + '>' + roomIcon(room) + '<span>' + esc(room.name) + '</span></button>') + '</th>').join('');
  const body = slots.map((slot, index) => {
    const boundary = slot.kind === 'after' && slots[index - 1]?.kind !== 'after';
    const now = cols.some(c=>c.date===data.today) && slot.start <= data.minute && slot.end > data.minute;
    const cells = cols.map(({room, date}, column) => {
      if (coverage[column].has(index)) return '';
      const hits = grouped[column].filter(item => overlaps(item, slot));
      if (!hits.length) return '<td>' + slotButton(data, room, date, slot) + '</td>';
      let span = 1;
      if (hits.length === 1 && !rendered[column].has(hits[0].id)) {
        while (slots[index + span] && overlaps(hits[0], slots[index + span]) && !grouped[column].some(item => item.id !== hits[0].id && overlaps(item, slots[index + span]))) coverage[column].add(index + span++);
      }
      const first = hits.filter(item => !rendered[column].has(item.id));
      hits.forEach(item => rendered[column].add(item.id));
      const content = filter === 'free' || !first.length ? hiddenBooking(hits) : first.map(item => reservationButton(item, {withTime: span > 1 || item.kind === 'after', withType: true})).join('');
      return '<td rowspan="' + span + '" class="occupied">' + content + '</td>';
    }).join('');
    return '<tr class="' + (boundary ? 'after-divider ' : '') + (slot.kind === 'break' ? 'break-row' : '') + '"><th scope="row" class="slot-head ' + (now ? 'now-slot' : '') + '"><strong>' + esc(slot.label) + '</strong><small>' + timeRange(slot.start, slot.end) + '</small></th>' + cells + '</tr>';
  }).join('');
  return '<div class="timetable-scroll desktop-schedule" tabindex="0" aria-label="가로로 이동할 수 있는 시간표"><table class="timetable"><thead><tr><th scope="col" class="slot-head">시간대</th>' + columnHeads + '</tr></thead><tbody>' + body + '</tbody></table></div>';
}

function weekCell(view, room, date, records) {
  const count = availableCount(view.data, room, date, records);
  const list = records.length ? (view.filter === 'free'
    ? hiddenBooking(records)
    : records.map(record => reservationButton(record, {compact: true, withTime: true})).join('')) : '<span class="week-empty">등록된 예약 없음</span>';
  const label = count ? '빈 시간 ' + count + '개' : '일간 보기';
  return '<div class="week-cell">' + list + '<button type="button" class="week-open ' + (count ? 'has-space' : '') + '" data-action="room-day" ' + attr('id', room.id) + ' ' + attr('date', date) +
    ' aria-label="' + esc(room.name + ' ' + dayFull(date) + ' ' + label) + '"><span>' + label + '</span>' + icon('right', 12) + '</button></div>';
}
function weekBoard(view, roomList, dates, getRecords) {
  const {today} = view.data;
  const heads = dates.map(date => '<th scope="col" class="' + (today === date ? 'is-today' : '') + '"><span>' + days[weekday(date)] + '<small>' + shortDate(date) + '</small></span></th>').join('');
  const rows = roomList.map(room => '<tr><th scope="row"><button type="button" class="heading-room" data-action="room" ' + attr('id', room.id) + '>' + roomIcon(room) + '<span>' + esc(room.name) + '</span></button></th>' +
    dates.map(date => '<td class="' + (today === date ? 'is-today' : '') + '">' + weekCell(view, room, date, getRecords(room.id, date)) + '</td>').join('') + '</tr>').join('');
  return '<div class="week-scroll desktop-schedule" tabindex="0" aria-label="특별실별 주간 시간표"><table class="week-board"><thead><tr><th scope="col">특별실</th>' + heads + '</tr></thead><tbody>' + rows + '</tbody></table></div>';
}
function mobileWeek(view, rooms, dates, currentRoom, getRecords) {
  return '<div class="mobile-timetable mobile-week">' + dates.map(date => {
    const selected = date === view.day;
    const count = rooms.reduce((total, room) => total + getRecords(room.id, date).length, 0);
    const body = !selected ? '' : currentRoom ? '<div class="mobile-hours">' + daySlots(view.data, currentRoom, date, getRecords(currentRoom.id, date), view.filter) + '</div>' :
      '<div class="mobile-week-rooms">' + rooms.map(room => '<section><h3>' + roomIcon(room) + esc(room.name) + '</h3>' + weekCell(view, room, date, getRecords(room.id, date)) + '</section>').join('') + '</div>';
    return '<article class="mobile-room mobile-week-day"><button type="button" class="mobile-room-label" data-action="day" ' + attr('date', date) + ' aria-expanded="' + selected + '">' +
      '<span class="day-disc">' + days[weekday(date)] + '</span><span><strong>' + dayFull(date) + '</strong><small>' + count + '건 예약' + (date === view.data.today ? ' · 오늘' : '') + '</small></span>' +
      icon(selected ? 'down' : 'right', 16) + '</button>' + body + '</article>';
  }).join('') + '</div>';
}

export function renderSchedule(view) {
  const {data, day, room, range, favorite, filter, density} = view;
  const {rooms, today, reservations} = data;
  const currentRoom = rooms.find(item => item.id === room);
  const roomList = currentRoom ? [currentRoom] : rooms;
  const week = range === 'week';
  const start = weekStart(day);
  const loading = view.loadedWeek !== start;
  const dates = Array.from({length: 7}, (_, index) => addDays(start, index));
  const rangeLabel = dayLabel(start) + ' ~ ' + dayLabel(dates[6]);
  const index = new Map();
  for (const record of reservations) {
    const key = record.roomId + '|' + record.date;
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(record);
  }
  const getRecords = (id, date) => index.get(id + '|' + date) ?? [];
  const count = reservations.filter(record => (week ? dates.includes(record.date) : record.date === day) && (!currentRoom || currentRoom.id === record.roomId)).length;
  const dateButtons = dates.map(date => '<button type="button" class="date-tile ' + (date === day ? 'active ' : '') + (date === today ? 'today' : '') + '" data-action="day" ' + attr('date', date) + ' ' + active(date === day) + ' aria-label="' + dayFull(date) + (date === today ? ', 오늘' : '') + '"><span>' + days[weekday(date)] + '</span><strong>' + shortDate(date) + '</strong>' + (date === today ? '<i aria-hidden="true"></i>' : '') + '</button>').join('');
  const schedule = loading ? '<div class="empty" role="status">시간표를 불러오고 있습니다.</div>' : !rooms.length ? empty('등록된 특별실이 없습니다. 관리자 화면에서 특별실을 추가해 주세요.') : (
    (week && !currentRoom ? weekBoard(view, rooms, dates, getRecords) :
      timetable(data, week ? dates.map(date => ({room: currentRoom, date})) : roomList.map(room => ({room, date: day})), week, filter, getRecords)) +
    (week ? mobileWeek(view, roomList, dates, currentRoom, getRecords) :
      '<div class="mobile-timetable">' + roomList.map(room => roomSection(view, room, getRecords(room.id, day))).join('') + '</div>')
  );
  const wide = density !== 'compact';
  return '<div class="workspace schedule-workspace">' +
    '<section class="overview"><div class="overview-main"><p class="overview-date">' + icon('calendar', 17) + (week ? rangeLabel : dayFull(day)) + '</p><h1>' + esc(currentRoom?.name || '전체 특별실 시간표') + '</h1>' +
    (currentRoom?.description ? '<p class="overview-description">' + esc(currentRoom.description) + '</p>' : '') + '</div>' +
    '<dl class="summary">' + (!currentRoom ? '<div><dt>운영 특별실</dt><dd>' + rooms.length + '<small>실</small></dd></div>' : '') + '<div><dt>' + (week ? '주간 예약' : '선택일 예약') + '</dt><dd>' + (loading ? '—' : count + '<small>건</small>') + '</dd></div></dl></section>' +
    roomsNav(rooms, currentRoom, favorite) +
    '<section class="board ' + (wide ? '' : 'compact ') + (filter === 'muted' ? 'muted' : '') + '" aria-label="예약 시간표"><div class="board-tools">' +
    '<div class="date-control">' + button('previous', '', {glyph: 'left', attrs: 'aria-label="이전 ' + (week ? '주' : '날짜') + '"'}) +
    '<label class="date-picker" title="날짜 직접 선택">' + icon('calendar', 17) + '<strong>' + (week ? shortDate(dates[0]) + '–' + shortDate(dates[6]) : dayFull(day)) + '</strong><input id="choose-day" type="date" value="' + esc(day) + '" aria-label="날짜 직접 선택"></label>' +
    button('next', '', {glyph: 'right', attrs: 'aria-label="다음 ' + (week ? '주' : '날짜') + '"'}) + button('today', '오늘', {className: 'today-btn'}) + '</div>' +
    '<div class="schedule-options"><div class="view-switch" role="group" aria-label="시간표 보기">' +
    button('range', '일간', {attrs: attr('id', 'day') + ' ' + active(!week)}) + button('range', '주간', {attrs: attr('id', 'week') + ' ' + active(week)}) + '</div>' +
    '<label class="filter-control">' + icon('list', 16) + '<select id="schedule-filter" aria-label="시간표 표시">' + opt('all', '전체 시간', filter) + opt('muted', '빈 시간 강조', filter) + opt('free', '예약 숨기기', filter) + '</select></label>' +
    button('density', wide ? '간격 좁게' : '간격 넓게', {glyph: 'list', className: 'density-btn', attrs: 'title="시간표의 행과 예약 카드 간격을 조절합니다" ' + active(!wide)}) + '</div></div>' +
    '<div class="date-strip" aria-label="이번 주 날짜 선택">' + dateButtons + '</div>' + leg() + schedule + '</section></div>';
}

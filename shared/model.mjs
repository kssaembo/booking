export const tables = ['Settings', 'Rooms', 'Periods', 'Groups', 'Users', 'Reservations', 'RecurringRules', 'ReservationExceptions', 'ImportBatches', 'SchoolCalendar', 'AuditLogs', 'Sessions', 'LoginLimits'];
export const backupTables = tables.filter(name => !['Users', 'Sessions', 'LoginLimits', 'AuditLogs'].includes(name));
export const days = ['일', '월', '화', '수', '목', '금', '토'];
export const kinds = {regular: '일반 예약', fixed: '고정 수업', event: '학교 행사·외부 강의', after: '방과후 수업'};
export const calendarTypes = {holiday: '공휴일', vacation: '방학', closure: '휴업일·개교기념일', event: '학교 행사', excluded: '지정 제외일', restricted: '이용 제한'};
export const roomIcons = {ball: '체육', layers: '다목적', spark: '미래형', flask: '과학', leaf: '예절', music: '음악', book: '도서', screen: '컴퓨터', art: '미술', room: '기타'};
export const initialSettings = {
  id: 'school', title: '우리 학교 특별실 예약 서비스', installation: 'school', access: 'public', year: '', terms: [],
  afterStart: 880, afterEnd: 1060, afterStep: 60, codeLength: 6, sessionDays: 14, auditDays: 90,
  policy: {sameDay: true, weekends: false, advance: 90, maxMinutes: 180, maxDaily: 4, editBefore: 0, userBooking: true}
};

export function dateISO(ms = Date.now()) {
  return new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
}
export function seoulMinute(ms = Date.now()) {
  const date = new Date(ms + 9 * 3600000);
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}
export function isDate(value) {
  if (typeof value !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(value)) return false;
  const ms = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}
export function addDays(date, count) {
  return new Date(Date.parse(date + 'T00:00:00Z') + 86400000 * count).toISOString().slice(0, 10);
}
export function weekday(date) {
  return new Date(date + 'T00:00:00Z').getUTCDay();
}
export function weekStart(date) { return addDays(date, -((weekday(date) + 6) % 7)); }
export function minuteText(value) {
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}
export function minuteValue(value) {
  if (Number.isInteger(value) && value >= 0 && value <= 1440) return value;
  if (typeof value !== 'string' || !/^\d{1,2}:\d{2}$/.test(value)) return NaN;
  const [hours, minutes] = value.split(':').map(Number);
  return hours <= 24 && minutes < 60 && (hours < 24 || minutes === 0) ? hours * 60 + minutes : NaN;
}
export function overlaps(a, b) { return a.start < b.end && b.start < a.end; }
export function intersects(a, b) { return a.roomId === b.roomId && a.date === b.date && overlaps(a, b); }
export function sortReservations(a, b) { return a.date.localeCompare(b.date) || a.start - b.start || a.end - b.end; }

export function periodsFor(settings, periods) {
  const after = [];
  for (let start = settings.afterStart; start < settings.afterEnd; start += settings.afterStep) {
    const number = after.length + 1;
    after.push({id: `after-${number}`, label: `방과후 ${number}부`, start, end: Math.min(settings.afterEnd, start + settings.afterStep), kind: 'after'});
  }
  return [...periods, ...after].sort((a, b) => a.start - b.start);
}

export function roomBlock(room, date, start, end, settings, calendar, {admin = false, policy = true} = {}) {
  if (!room?.active) return '운영 중인 특별실을 선택해 주세요.';
  if (!room.days.includes(weekday(date))) return '특별실 운영 요일이 아닙니다.';
  if (start < room.start || end > room.end) return '특별실 운영 시간 밖입니다.';
  if (!admin && policy && !settings.policy.weekends && [0, 6].includes(weekday(date))) return '주말 예약이 제한되어 있습니다.';
  const restriction = calendar.find(item => item.type === 'restricted' && date >= item.start && date <= item.end && (!item.roomId || item.roomId === room.id));
  return restriction ? `이용 제한 · ${restriction.label}` : '';
}

export function emptyState(installation = 'school') {
  const state = Object.fromEntries(tables.map(table => [table, []]));
  state.Settings.push({...initialSettings, installation, policy: {...initialSettings.policy}});
  state.Periods = [
    ['1교시', 540, 580], ['2교시', 590, 630], ['3교시', 640, 680], ['4교시', 690, 730],
    ['점심시간', 730, 780], ['5교시', 780, 820], ['6교시', 830, 870]
  ].map(([label, start, end], index) => ({id: `period-${index + 1}`, label, start, end, kind: label === '점심시간' ? 'break' : 'class'}));
  return state;
}

export function parseCsv(source, delimiter = ',') {
  const rows = [];
  let row = [], cell = '', quoted = false;
  const text = source.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === delimiter) { row.push(cell); cell = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += char;
  }
  if (quoted) throw new Error('닫히지 않은 따옴표가 있습니다.');
  if (row.length || cell) { row.push(cell); rows.push(row); }
  return rows;
}

export function stringifyCsv(rows) {
  return '\uFEFF' + rows.map(row => row.map(value => {
    let cell = String(value ?? '');
    if (/^[\s\uFEFF]*[=+\-@]/.test(cell) || /^[\t\r\n]/.test(cell)) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n');
}

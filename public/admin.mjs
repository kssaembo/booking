import {addDays, calendarTypes, days, kinds, minuteText, parseCsv, roomIcons, stringifyCsv} from '/shared/model.mjs';
import {importHeaders, recurrenceModes} from '/shared/recurrence.mjs';
import {$, $$, bindForm, button, checked, confirmPanel, download, empty, esc, formError, icon, input, notify, opt, panel, pill, rpc, select, submit, toggle, values} from './ui.mjs';
import {makeXlsx, readXlsx} from './xlsx.mjs';

const menu = [ ['home', '운영 대시보드', 'grid'], ['reservations', '예약 관리', 'calendar'], ['imports', '일괄 예약', 'upload'], ['rooms', '특별실', 'room'], ['periods', '교시·방과후', 'clock'], ['groups', '사용자·접속 코드', 'user'], ['calendar', '학사일정', 'calendar'], ['settings', '운영 정책', 'settings'], ['data', '백업·학년도', 'layers'] ];
const headers = ['일자', '특별실', '시작', '종료', '사용자', '예약 유형', '이용 목적', '상태'];
const fields = ['room', 'kind', 'days', 'start', 'end', 'group', 'purpose', 'mode', 'from', 'to', 'dates'];
const targeted = id => `data-id="${esc(id)}"`;
const byId = (list, id) => list.find(item => item.id === id);
const newRow = () => ({room: '', kind: 'fixed', days: '월', start: '1교시', end: '1교시', group: '', purpose: '', mode: 'weekly', from: '', to: '', dates: ''});
const exclusionNames = {weekend: '주말', ...calendarTypes};
const exclusionDefaults = Object.fromEntries(Object.keys(kinds).map(kind => [kind, Object.keys(exclusionNames).filter(key => kind !== 'after' || key !== 'vacation')]));
const useCount = value => `${Number(value).toLocaleString('ko-KR')}건`;

export async function mountAdmin({bookingPanel, detailPanel, today, onSignOut}) {
  const base = $('#admin-shell');
  const current = {page: 'home', data: null, query: {from: today, to: addDays(today, 30), page: 0}, busy: false, draft: null};
  const roomOpts = (selected, addAll = false) => (addAll ? opt('', '전체 특별실', selected) : opt('', '특별실 선택', selected)) + current.data.rooms.map(item => opt(item.id, item.name, selected)).join('');
  const activeOpts = (list, name, chosen) => opt('', '선택', chosen) + list.filter(item => item.active).map(item => opt(item.id, item[name], chosen)).join('');
  const bookingUserOpts = chosen => opt('', '선택', chosen) + opt('__admin__', '관리자', chosen) + current.data.groups.filter(item => item.active).map(item => opt(item.id, item.label, chosen)).join('');
  const roomImageFor = room => room.image || ({ball:'/assets/rooms/gym.jpg',layers:'/assets/rooms/multipurpose.jpg',spark:'/assets/rooms/future-science.jpg',flask:'/assets/rooms/science.jpg',leaf:'/assets/rooms/etiquette.jpg'}[room.icon]) || '/assets/rooms/default.jpg';
  const newDraft = () => ({rows: [newRow()], options: {from: today, to: addDays(today, 30), termId: '', mode: 'weekly', exclusions: structuredClone(exclusionDefaults)}, batchId: '', mode: 'direct', preview: null, operation: crypto.randomUUID()});
  const editOptions = () => ({admin: true, adminData: current.data, done: reload});

  async function reload() {
    if (!base.isConnected) return;
    const query = current.page === 'home' ? {from: today, to: today} : current.query;
    try { current.data = await rpc('adminData', query); draw(); }
    catch (error) {
      if (['FORBIDDEN', 'ACCESS_REQUIRED'].includes(error.code)) { await onSignOut(); return; }
      notify(error.message, true);
      if (!current.data) base.innerHTML = empty(error.message);
    }
  }
  function draw() {
    const data = current.data;
    const content = {home: homePage, reservations: reservationsPage, imports: importsPage, rooms: roomsPage, periods: periodsPage, groups: groupsPage, calendar: calendarPage, settings: settingsPage, data: dataPage}[current.page]();
    base.innerHTML = `<aside class="admin-nav"><div class="admin-brand">${icon('settings', 20)} 관리자 모드</div><nav aria-label="관리자 메뉴">${menu.map(([id, label, glyph]) => button('admin-page', label, {glyph, className: current.page === id ? 'active' : '', attrs: targeted(id) + (current.page === id ? ' aria-current="page"' : '')})).join('')}</nav>${button('admin-logout', '관리자 로그아웃', {glyph: 'lock', className: 'sign-out'})}</aside><section class="admin-content"><div class="admin-heading"><div><p>${esc(data.settings.title)} 운영</p><h1>${menu.find(([id]) => id === current.page)[1]}</h1></div></div>${content}</section>`;
    wire();
  }
  function homePage() {
    const data = current.data;
    const roomList = data.rooms.filter(item => item.active).map(room => {
      const count = data.reservations.filter(item => item.roomId === room.id).length;
      return `<div class="admin-list-row"><span class="room-icon tone-${esc(room.icon)}">${icon(room.icon)}</span><strong>${esc(room.name)}</strong><span>${useCount(count)}</span></div>`;
    }).join('');
    return `<div class="admin-stats"><div><span>오늘 예약</span><strong>${useCount(data.total)}</strong></div><div><span>운영 특별실</span><strong>${data.rooms.filter(item => item.active).length}실</strong></div><div><span>등록 배치</span><strong>${useCount(data.totals.batches)}</strong></div></div><div class="admin-columns"><section class="admin-card"><h2>오늘의 특별실 이용 현황</h2>${roomList || empty('운영 중인 특별실이 없습니다.')}</section><section class="admin-card"><h2>최근 예약·설정 변경</h2>${data.logs.length ? data.logs.slice(0, 8).map(log => `<div class="admin-list-row"><strong>${esc(log.event)}</strong><small>${esc(log.details)}</small><time>${esc(log.at.slice(0, 10))}</time></div>`).join('') : empty('최근 변경 기록이 없습니다.')}</section></div><section class="admin-card"><h2>최근 일괄 예약 작업</h2>${batchTable(data.batches.slice(0, 5))}</section>`;
  }
  function reservationsPage() {
    const {query, data} = current;
    return `<section class="admin-card"><form id="admin-query" class="inline-form">${input('from', '시작일', query.from, 'date', 'required')}${input('to', '종료일', query.to, 'date', 'required')}${select('roomId', '특별실', roomOpts(query.roomId, true))}${input('search', '수업명·사용자 검색', query.search, 'search')}${toggle('canceled', '취소 포함', query.canceled)}${submit('조회')}${formError}</form></section>
      <section class="admin-card"><div class="section-heading"><h2>예약 ${useCount(data.total)}</h2><div class="button-row">${button('admin-book', '개별 등록', {glyph: 'plus', className: 'primary'})}${button('admin-bulk', '선택 취소')}</div></div>
      ${data.reservations.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th><input id="select-reservations" type="checkbox" aria-label="현재 페이지 전체 선택"></th><th>날짜·시간</th><th>특별실</th><th>사용자</th><th>수업명</th><th>예약 유형</th><th></th></tr></thead><tbody>${data.reservations.map(item => `<tr><td><input type="checkbox" name="reservation" value="${esc(item.id)}" aria-label="${esc(item.purpose)} 선택" ${item.status !== 'active' ? 'disabled' : ''}></td><td>${esc(item.date)} <small>${minuteText(item.start)}–${minuteText(item.end)}</small></td><td>${esc(item.roomName)}</td><td>${esc(item.groupLabel)}</td><td>${esc(item.purpose)}</td><td>${pill(item.status === 'active' ? kinds[item.kind] : '취소', item.kind)}</td><td>${button('admin-detail', '상세', {attrs: targeted(item.id), className: 'small'})}</td></tr>`).join('')}</tbody></table></div>` : empty('해당 조건에 맞는 예약이 없습니다.')}
      <div class="pagination">${button('admin-pageprev', '이전', {attrs: query.page ? '' : 'disabled'})}<span>${query.page + 1} / ${Math.max(1, Math.ceil(data.total / 100))}</span>${button('admin-pagenext', '다음', {attrs: (query.page + 1) * 100 < data.total ? '' : 'disabled'})}</div></section>`;
  }
  function batchTable(items) {
    if (!items.length) return empty('일괄 등록 기록이 없습니다.');
    return `<div class="table-wrap"><table class="data-table"><thead><tr><th>등록일</th><th>상태</th><th>원본 행</th><th>저장</th><th>충돌 제외</th><th>관리</th></tr></thead><tbody>${items.map(item => `<tr><td>${esc(item.at.slice(0, 10))}</td><td>${pill(item.status === 'active' ? '등록 완료' : '취소', item.status === 'active' ? 'regular' : '')}</td><td>${item.source}</td><td>${useCount(item.count)}</td><td>${useCount(item.skipped)}</td><td class="button-row">${item.status === 'active' ? button('admin-batchEdit', '열기·수정', {attrs: targeted(item.id), className: 'small'}) + button('admin-batchCancel', '일괄 취소', {attrs: targeted(item.id), className: 'small'}) : ''}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function importsPage() {
    const draft = current.draft ??= newDraft();
    const options = draft.options;
    const preview = draft.preview;
    const needsDocument = draft.mode === 'docs' && !draft.documentReport;
    const modes = {direct: '웹 표 입력', paste: '표 붙여넣기', file: '엑셀·CSV 파일', docs: '학교 문서 가져오기', weekly: '주간 시간표 붙여넣기'};
    const optional = (key, label, type = 'text') => input(key, label, options[key], type);
    return `<section class="admin-card import-card">
      <div class="section-heading"><h2>${draft.batchId ? '일괄 예약 수정' : '새 일괄 예약'}</h2><div class="button-row">${button('admin-template', 'CSV 양식', {attrs: targeted('csv')})}${button('admin-template', 'XLSX 양식', {attrs: targeted('xlsx')})}${draft.batchId ? button('admin-importReset', '새 작업') : ''}</div></div>
      <div class="step-line"><span class="active">1 기간·입력</span><span class="${preview ? 'active' : ''}">2 검증·미리보기</span><span class="${preview && !preview.errors.length ? 'active' : ''}">3 최종 등록</span></div>
      <div class="import-review-actions"><span class="note">${needsDocument ? '먼저 원본 문서를 불러와 주세요.' : draft.documentReport?.issues.some(item=>/연결/.test(item.reason)) ? '먼저 아래에서 특별실 연결을 확인해 주세요.' : preview?.errors.length ? '아래 입력 오류를 수정한 뒤 다시 확인해 주세요.' : '예약 내용을 확인한 뒤 최종 반영합니다.'}</span>${button('admin-preview', '검증 미리보기', {glyph:'search',className:'primary review-ready',attrs:current.busy || needsDocument || !draft.rows.length || draft.documentReport?.issues.some(item=>/연결/.test(item.reason)) ? 'disabled' : ''})}</div>
      <form id="import-settings" class="inline-form">${optional('from', '공통 시작일', 'date')}${optional('to', '공통 종료일', 'date')}${select('termId', '학기', opt('', '직접 기간 지정') + current.data.settings.terms.filter(item => item.kind === 'term').map(item => opt(item.id, item.label, options.termId)).join(''))}${select('mode', '기본 반복 유형', Object.entries(recurrenceModes).map(([key, label]) => opt(key, label, options.mode)).join(''))}</form>
      <details class="exclusions"><summary>예약 유형별 제외일</summary>${Object.entries(kinds).map(([kind, label]) => `<div class="exclusion-line"><strong>${esc(label)}</strong>${Object.entries(exclusionNames).map(([key, value]) => `<label class="toggle"><input type="checkbox" name="exclude" data-kind="${kind}" value="${key}" ${checked(options.exclusions?.[kind]?.includes(key))} ${key === 'restricted' ? 'disabled' : ''}> ${esc(value)}</label>`).join('')}</div>`).join('')}</details>
      <div class="button-row import-modes">${Object.entries(modes).map(([key, label]) => button('admin-importMode', label, {attrs: targeted(key), className: draft.mode === key ? 'soft-selected' : ''})).join('')}</div>
      ${draft.mode === 'paste' ? `<form id="paste-form" class="stack"><label class="field"><span>표 복사·붙여넣기</span><textarea rows="4" name="paste" required placeholder="엑셀이나 Google 스프레드시트의 표를 붙여넣으세요."></textarea></label><p class="note">한글에서 표가 붙여넣어지지 않으면 엑셀을 거쳐 다시 복사해 주세요.</p>${formError}<div class="button-row">${submit('표 불러오기')}</div></form>` : ''}
      ${draft.mode === 'docs' ? documentsMarkup(draft) : ''}
      ${documentReportMarkup(draft.documentReport)}
      ${draft.mode === 'file' ? '<label class="field file-upload"><span>XLSX 또는 CSV 파일</span><input id="import-file" type="file" accept=".csv,.xlsx"></label>' : ''}
      ${draft.mode === 'weekly' ? `<form id="weekly-form" class="stack"><div class="form-grid">${select('room', '특별실', activeOpts(current.data.rooms, 'name'), 'required')}${select('kind', '예약 유형', Object.entries(kinds).map(([key, label]) => opt(key, label, 'fixed')).join(''))}${select('group', '기본 사용자', bookingUserOpts(draft.document?.group), 'required')}</div><label class="field"><span>교시 × 월요일~금요일</span><textarea rows="5" name="paste" required placeholder="교시&#9;월&#9;화&#9;수&#9;목&#9;금"></textarea></label><p class="note">첫 열에 교시를 두고 월~금 순으로 붙여넣으세요. 각 셀에는 ‘수업명’ 또는 ‘사용자 | 수업명’을 입력할 수 있습니다.</p>${formError}<div class="button-row">${submit('예약 입력표로 변환')}</div></form>` : ''}
      <div class="table-wrap"><table class="data-table import-table"><thead><tr><th>행</th>${importHeaders.map(label => `<th>${label}</th>`).join('')}<th></th></tr></thead><tbody>${draft.rows.map(rowMarkup).join('')}</tbody></table></div>
      <div class="button-row">${button('admin-importAdd', '행 추가', {glyph: 'plus'})}</div>
      <div aria-live="polite">${current.busy ? '<p class="note" role="status">서버에서 예약을 확인하고 있습니다.</p>' : ''}${preview ? previewMarkup(preview) : ''}</div></section>
      <section class="admin-card"><h2>일괄 등록 이력</h2>${batchTable(current.data.batches)}</section>`;
  }
  function documentsMarkup(draft) {
    const doc=draft.document ?? {};
    const typeList={fixed:'교과전담 및 특별실 운영계획',after:'방과후학교 시간표',event:'학교 일정 PDF'};
    const type=doc.type ?? 'fixed';
    const terms=current.data.settings.terms.filter(item=>item.kind==='term');
    return `<form id="booking-doc-form" class="stack" data-document-type="${esc(type)}">
      <div class="form-grid">${select('type','문서 종류',Object.entries(typeList).map(([id,text])=>opt(id,text,type)).join(''))}${select('group','문서에 사용자가 없을 때',bookingUserOpts(doc.group).replace('>선택<','>관리자로 자동 지정<'))}</div>
      <div id="booking-doc-dates" class="form-grid">${select('term','저장된 학기',opt('','직접 지정 또는 문서 날짜',doc.term)+terms.map(item=>opt(item.id,item.label,doc.term)).join(''))}${input('from','적용 시작일',doc.from,'date')}${input('to','적용 종료일',doc.to,'date')}</div>
      <div id="booking-doc-month" class="form-grid">${input('month','PDF 기준 연월 (선택)',doc.month,'month')}</div>
      <label class="field file-upload"><span>원본 문서${draft.documentFile ? ` · 현재 파일: ${esc(draft.documentFile.name)}` : ''}</span><input id="booking-doc-file" name="document" type="file" accept=".hwp,.hwpx,.pdf" ${draft.documentFile ? '' : 'required'}></label>
      <details ${doc.aliases ? 'open' : ''}><summary>문서의 장소 이름을 특별실과 직접 연결</summary><label class="field"><span>한 줄에 ‘문서의 장소 = 등록된 특별실’ 형식으로 입력</span><textarea name="aliases" rows="3" placeholder="도서관 = 도서실">${esc(doc.aliases)}</textarea></label></details>
      <p id="booking-doc-help" class="note"></p><p id="booking-doc-progress" class="note" aria-live="polite"></p>${formError}<div>${submit('문서에서 예약 불러오기')}</div></form>`;
  }
  function documentReportMarkup(result) {
    if (!result) return '';
    const matchable = result.issues.filter(item => /연결/.test(item.reason));
    return `<section class="preview document-report"><h3>${esc(result.name)} 분석 결과</h3><p>예약 후보 ${result.count}개 · 확인할 항목 ${result.issues.length}개</p>${result.notes.map(note=>`<p class="note">${esc(note)}</p>`).join('')}${result.issues.length ? `<details open><summary>등록 전에 확인해 주세요</summary><div class="scroll-list">${result.issues.map(item=>`<div class="document-issue"><div><strong>${esc(item.place)}</strong><span>${esc(item.reason)}${item.detail ? `<br>${esc(item.detail)}` : ''}</span></div>${/연결/.test(item.reason) ? `<label class="field"><span>연결할 특별실</span><select data-room-match data-source="${esc(item.place)}">${roomOpts('', false)}${opt('__skip__', '등록하지 않음')}</select></label>` : ''}</div>`).join('')}</div>${matchable.length ? `<div class="button-row">${button('admin-applyRoomMatches', '연결 확인', {glyph: 'check', className: 'primary'})}<span class="note">모든 장소를 연결하거나 ‘등록하지 않음’을 선택해 주세요.</span></div>` : ''}</details>` : '<p class="note">특별실 연결이 완료되었습니다. 위의 검증 미리보기를 눌러 주세요.</p>'}</section>`;
  }
  function rowMarkup(row, index) {
    const selectRow = (key, options) => `<select data-col="${key}" aria-label="${index + 1}행 ${importHeaders[fields.indexOf(key)]}">${options}</select>`;
    const cell = key => {
      if (key === 'kind' || key === 'mode') {
        const labels = key === 'kind' ? kinds : recurrenceModes;
        return selectRow(key, opt('', '기본값', row[key]) + (!Object.hasOwn(labels, row[key]) && row[key] ? opt(row[key], row[key], row[key]) : '') + Object.entries(labels).map(([value, label]) => opt(value, label, row[key] === label ? value : row[key])).join(''));
      }
      const value = key === 'days' ? String(Array.isArray(row[key]) ? row[key].join(',') : row[key]).split(/[,/\s]+/).map(day => /^\d$/.test(day) ? ['일','월','화','수','목','금','토'][Number(day)] : day.replace(/요일$/, '')).filter(Boolean).join(', ') : Array.isArray(row[key]) ? row[key].join(',') : row[key];
      return `<input data-col="${key}" value="${esc(value)}" ${key === 'from' || key === 'to' ? 'placeholder="YYYY-MM-DD"' : key === 'days' ? 'placeholder="예: 월, 수, 금"' : ''} aria-label="${index + 1}행 ${importHeaders[fields.indexOf(key)]}">`;
    };
    return `<tr data-row="${index}"><th>${index + 1}</th>${fields.map(key => `<td>${cell(key)}</td>`).join('')}<td>${button('admin-importRemove', '', {glyph: 'close', className: 'small', attrs: `${targeted(index)} aria-label="${index + 1}행 삭제"`})}</td></tr>`;
  }
  function previewMarkup(preview) {
    const rooms = current.data.rooms;
    const ready=preview.generated && !preview.duplicateId && !preview.errors.length && !current.busy;
    return `<section class="preview"><div class="section-heading"><h3>등록 전 최종 확인</h3>${button('admin-commit',preview.conflictCount ? '충돌 없는 예약 반영하기' : '예약 반영하기',{glyph:'check',className:'primary',attrs:targeted(preview.conflictCount?'skip':'strict')+(ready?'':' disabled')})}</div>${!ready ? '<p class="note">입력 오류를 해결하고 등록 가능한 예약이 있으면 반영 버튼이 활성화됩니다.</p>' : '<p class="note">아직 저장되지 않았습니다. 내용을 확인한 뒤 예약 반영하기를 눌러 주세요.</p>'}<div class="preview-counts"><span>원본 <strong>${preview.source}행</strong></span><span>생성 <strong>${useCount(preview.generated)}</strong></span><span>일정 제외 <strong>${useCount(preview.excluded)}</strong></span><span>충돌 <strong>${useCount(preview.conflictCount)}</strong></span><span>입력 오류 <strong>${preview.errors.length}행</strong></span></div>
      <p class="note">${Object.entries(preview.counts).map(([id, count]) => `${esc(byId(rooms, id)?.name)} ${useCount(count)}`).join(' · ')}</p>
      ${preview.duplicateId ? '<p class="form-error">같은 예약 규칙이 이미 등록되어 있습니다.</p>' : ''}
      ${preview.errors.length ? `<ul class="error-list">${preview.errors.map(item => `<li>${item.row}행 · ${esc(item.message)}</li>`).join('')}</ul>` : ''}
      ${preview.conflictCount ? `<details open><summary>충돌 상세 ${useCount(preview.conflictCount)}</summary><div class="scroll-list">${preview.conflicts.map(item => `<div>${item.row}행 · ${item.date} · ${esc(byId(rooms, item.roomId)?.name)} · ${minuteText(item.start)}–${minuteText(item.end)} · ${esc(item.message)}</div>`).join('')}</div></details>` : ''}
      ${preview.dates.length ? `<details><summary>날짜별 예약 보기 ${preview.dates.length}/${preview.generated}건</summary><div class="scroll-list">${preview.dates.map(item => `<div>${esc(item.date)} · ${minuteText(item.start)}–${minuteText(item.end)} · ${esc(byId(rooms, item.roomId)?.name)} · ${esc(item.purpose)}</div>`).join('')}</div></details>` : ''}
      ${preview.generated && !preview.duplicateId && !preview.errors.length ? `<div class="button-row">${button('admin-commit', preview.conflictCount ? '충돌 없는 예약 등록' : '최종 일괄 등록', {className: 'primary', attrs: targeted(preview.conflictCount ? 'skip' : 'strict') + (current.busy ? ' disabled' : '')})}${preview.conflictCount ? button('admin-commit', '기존 예약 대체', {className: 'danger-soft', attrs: targeted('replace') + (preview.conflicts.some(item => !item.replaceable) || current.busy ? ' disabled' : '')}) : ''}${button('admin-dropPreview', '미리보기 닫기')}</div>` : ''}</section>`;
  }
  function roomsPage() {
    const list = [...current.data.rooms].sort((a, b) => a.order - b.order);
    return `<section class="admin-card"><div class="section-heading"><h2>특별실 목록</h2>${button('admin-roomEdit', '특별실 추가', {glyph: 'plus', className: 'primary'})}</div><p class="note">목록을 드래그하거나 순서 버튼으로 재배치할 수 있습니다. 대표 이미지는 설정에서 변경할 수 있습니다.</p>${list.length ? list.map((room, index) => `<div class="admin-list-row room-manage" draggable="true" ${targeted(room.id)}><img class="admin-room-thumb" src="${esc(roomImageFor(room))}" alt=""><span class="room-icon tone-${esc(room.icon)}">${icon(room.icon)}</span><div><strong>${esc(room.name)}</strong><small>${room.days.map(day => days[day]).join('·')} ${minuteText(room.start)}–${minuteText(room.end)}</small></div>${pill(room.active ? '운영 중' : '비활성', room.active ? 'regular' : '')}<span class="spacer"></span>${button('admin-roomMove', '위', {attrs: `${targeted(room.id)} data-dir="-1" ${index === 0 ? 'disabled' : ''}`, className: 'small'})}${button('admin-roomMove', '아래', {attrs: `${targeted(room.id)} data-dir="1" ${index === list.length - 1 ? 'disabled' : ''}`, className: 'small'})}${button('admin-roomEdit', '설정', {attrs: targeted(room.id)})}</div>`).join('') : empty('특별실을 추가해 주세요.')}</section>`;
  }
  function periodsPage() {
    const config = current.data.settings;
    return `<section class="admin-card"><form id="period-form" class="stack"><h2>교시·학교 시간표</h2><div id="period-lines">${current.data.periods.map(periodLine).join('')}</div><div>${button('admin-periodAdd', '시간대 추가', {glyph: 'plus'})}</div><h2>방과후 운영</h2><div class="form-grid">${input('afterStart', '시작 시각', minuteText(config.afterStart), 'time', 'required')}${input('afterEnd', '종료 시각', minuteText(config.afterEnd), 'time', 'required')}${input('afterStep', '간격(분)', config.afterStep, 'number', 'min="10" max="180" required')}</div>${formError}<div class="dialog-actions">${submit()}</div></form></section>`;
  }
  function periodLine(item = {}) {
    return `<div class="settings-line" data-period ${targeted(item.id || '')}>${input('label', '시간대', item.label, 'text', 'required maxlength="30"')}${input('start', '시작', item.start === undefined ? '' : minuteText(item.start), 'time', 'required')}${input('end', '종료', item.end === undefined ? '' : minuteText(item.end), 'time', 'required')}${select('kind', '분류', opt('class', '수업·활동', item.kind) + opt('break', '점심·휴식', item.kind))}${button('admin-removeLine', '삭제', {attrs: 'data-line="period"', className: 'small'})}</div>`;
  }
  function groupsPage() {
    const data = current.data;
    return `<section class="admin-card"><div class="section-heading"><h2>사용자</h2><div class="button-row">${button('admin-classes', '학급 목록 자동 생성')}${button('admin-groupEdit', '사용자 추가', {glyph: 'plus', className: 'primary'})}</div></div><p class="note">학급, 전담교사, 업무 담당처럼 예약에 표시할 사용자 단위를 관리합니다.</p><div class="group-list">${data.groups.map(group => `<div class="admin-list-row"><strong>${esc(group.label)}</strong>${pill(group.active ? '사용 중' : '비활성', group.active ? 'regular' : '')}${button('admin-groupEdit', '설정', {attrs: targeted(group.id), className: 'small'})}</div>`).join('') || empty('사용자를 등록해 주세요.')}</div></section>
      <section class="admin-card"><div class="section-heading"><h2>개인 접속 코드</h2>${button('admin-codes', '개인 접속 코드 발급', {glyph: 'plus', className: 'primary'})}</div><p class="note">접속 코드는 발급·재발급 직후에만 내려받을 수 있습니다.</p><div class="table-wrap"><table class="data-table"><thead><tr><th>사용자</th><th>상태</th><th>활성 세션</th><th>관리</th></tr></thead><tbody>${data.users.map(user => `<tr><td>${esc(byId(data.groups, user.groupId)?.label)}</td><td>${user.active ? '사용 중' : '비활성'}</td><td>${user.sessions}</td><td class="button-row">${button('admin-codeAction', '재발급', {attrs: `${targeted(user.id)} data-op="reissue"`, className: 'small'})}${button('admin-codeAction', '세션 종료', {attrs: `${targeted(user.id)} data-op="revoke"`, className: 'small'})}${user.active ? button('admin-codeAction', '비활성화', {attrs: `${targeted(user.id)} data-op="disable"`, className: 'small'}) : ''}</td></tr>`).join('')}</tbody></table></div>${data.users.length ? '' : empty('발급된 접속 코드가 없습니다.')}</section>`;
  }
  function calendarPage() {
    return `<section class="admin-card"><div class="section-heading"><h2>학교 일정과 이용 제한</h2>${button('admin-calendarEdit', '일정 추가', {glyph: 'plus', className: 'primary'})}</div><p class="note">공휴일과 대체공휴일을 등록하면 일괄 예약에서 제외할 수 있습니다. 이용 제한은 해당 날짜의 새 예약에 적용됩니다.</p>${current.data.calendar.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>일정</th><th>유형</th><th>기간</th><th>특별실</th><th></th></tr></thead><tbody>${[...current.data.calendar].sort((a, b) => a.start.localeCompare(b.start)).map(item => `<tr><td>${esc(item.label)}</td><td>${esc(calendarTypes[item.type])}</td><td>${esc(item.start)} ~ ${esc(item.end)}</td><td>${esc(byId(current.data.rooms, item.roomId)?.name || '전체')}</td><td>${button('admin-calendarEdit', '수정', {attrs: targeted(item.id), className: 'small'})}</td></tr>`).join('')}</tbody></table></div>` : empty('등록된 학사일정이 없습니다.')}</section>`;
  }
  function settingsPage() {
    const {settings} = current.data;
    const policy = settings.policy;
    return `<section class="admin-card"><form id="settings-form" class="stack"><h2>서비스 및 접근</h2><div class="form-grid">${input('title', '서비스 이름', settings.title, 'text', 'required maxlength="40"')}${input('year', '학년도 표시', settings.year, 'text', 'maxlength="10"')}${select('access', '학교 접근 정책', opt('public', '현황 공개 · 개인 코드로 예약', settings.access) + opt('school', '학교 공통 접근 코드', settings.access) + opt('workspace', 'Google Workspace 도메인', settings.access))}${input('codeLength', '개인 접속 코드 기본 자릿수', settings.codeLength, 'number', 'min="6" max="12" required')}${input('sessionDays', '일반 세션 유지(일)', settings.sessionDays, 'number', 'min="1" max="30" required')}${input('auditDays', '변경 이력 보존(일)', settings.auditDays, 'number', 'min="7" max="365" required')}</div><p class="note">현황 공개를 선택하면 서비스 주소를 아는 외부 방문자도 학교 이용 일정을 열람할 수 있습니다.</p><h2>일반 예약 정책</h2><div class="button-row">${toggle('userBooking', '일반 예약 허용', policy.userBooking)}${toggle('sameDay', '당일 예약 허용', policy.sameDay)}${toggle('weekends', '주말 예약 허용', policy.weekends)}</div><div class="form-grid">${input('advance', '예약 가능 범위(오늘부터 일수)', policy.advance, 'number', 'required min="0" max="365"')}${input('maxMinutes', '최대 연속 예약(분)', policy.maxMinutes, 'number', 'required min="10" max="1440"')}${input('maxDaily', '사용자별 하루 예약 건수', policy.maxDaily, 'number', 'required min="1" max="100"')}${input('editBefore', '변경 마감(예약 시작 전 분)', policy.editBefore, 'number', 'required min="0" max="10080"')}</div><h2>학기 및 학년도</h2><div id="term-lines">${settings.terms.map(termLine).join('')}</div><div>${button('admin-termAdd', '적용 기간 추가', {glyph: 'plus'})}</div>${formError}<div class="dialog-actions">${submit()}</div></form></section>`;
  }
  function termLine(item = {}) {
    return `<div class="settings-line" data-term ${targeted(item.id || '')}>${input('label', '구분 이름', item.label, 'text', 'required maxlength="40"')}${select('kind', '범위', opt('term', '학기', item.kind) + opt('year', '학년도', item.kind))}${input('start', '시작일', item.start, 'date', 'required')}${input('end', '종료일', item.end, 'date', 'required')}${button('admin-removeLine', '삭제', {attrs: 'data-line="term"', className: 'small'})}</div>`;
  }
  function dataPage() {
    const {totals} = current.data;
    return `<section class="admin-card"><h2>예약 내보내기</h2><form id="export-form" class="inline-form">${input('from', '시작일', current.query.from, 'date', 'required')}${input('to', '종료일', current.query.to, 'date', 'required')}${select('format', '형식', opt('csv', 'CSV') + opt('xlsx', 'XLSX'))}${formError}${submit('내려받기')}</form></section><section class="admin-card"><h2>학교 데이터 백업·복구</h2><p>현재 저장 기록 ${useCount(totals.reservations)}, 일괄 작업 ${useCount(totals.batches)}</p><div class="button-row">${button('admin-backup', '설정·예약 백업 다운로드', {glyph: 'layers', className: 'primary'})}<label class="field file-upload"><span>백업 JSON 복구</span><input type="file" id="restore-file" accept=".json"></label></div><p class="note">복구하면 현재 운영 설정과 예약 데이터가 백업으로 교체됩니다. 접속 코드와 세션은 백업에 포함되지 않습니다.</p></section><section class="admin-card"><h2>학년도 운영</h2><p>기존 예약을 보관하고, 특별실·교시·사용자 설정을 이어 사용합니다.</p>${button('admin-newYear', '새 학년도 설정 복사')}</section><section class="admin-card"><h2>관리 작업</h2><div class="button-row">${button('admin-revokeAdmins', '전체 관리자 세션 종료')}${button('admin-reset', '전체 데이터 초기화', {className: 'danger-soft'})}</div></section>`;
  }

  function readImportSettings() {
    const draft = current.draft;
    Object.assign(draft.options, values($('#import-settings', base)));
    for (const kind of Object.keys(kinds)) draft.options.exclusions[kind] = $$(`input[name="exclude"][data-kind="${kind}"]:checked`, base).map(item => item.value);
    for (const row of $$('tr[data-row]', base)) {
      const record = draft.rows[Number(row.dataset.row)];
      for (const field of $$('[data-col]', row)) record[field.dataset.col] = field.value;
    }
  }
  function tabularRows(rows) {
    if (rows[0]?.[0]?.trim() === '특별실') rows = rows.slice(1);
    if (rows.length > 500 || !rows.length) throw new Error('표 양식에 원본 데이터 1~500행을 입력해 주세요.');
    return rows.filter(row => row.some(value => String(value ?? '').trim())).map(row => Object.fromEntries(fields.map((key, index) => [key, String(row[index] ?? '').trim()])));
  }
  function convertText(raw) { return parseCsv(raw, raw.includes('\t') ? '\t' : ','); }
  function acceptClipboardTable(form) {
    const textarea = $('textarea', form);
    textarea.addEventListener('paste', event => {
      const html = event.clipboardData?.getData('text/html');
      const plain = event.clipboardData?.getData('text/plain');
      if (!html || plain?.includes('\t')) return;
      const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table');
      if (!table) return;
      event.preventDefault();
      textarea.value = [...table.rows].map(row => [...row.cells].map(cell => cell.textContent.trim().replace(/\s+/g, ' ')).join('\t')).join('\n');
    });
  }
  function setRows(rows, report = null) { readImportSettings(); current.draft.rows = rows; current.draft.documentReport = report; current.draft.preview = null; current.draft.mode = 'direct'; draw(); }

  function wire() {
    const query = $('#admin-query', base);
    if (query) bindForm(query, async data => { current.query = {...data, canceled: Boolean(data.canceled), page: 0}; await reload(); });
    const all = $('#select-reservations', base);
    if (all) all.onchange = () => $$('[name="reservation"]:not(:disabled)', base).forEach(item => { item.checked = all.checked; });
    const paste = $('#paste-form', base);
    if (paste) { acceptClipboardTable(paste); bindForm(paste, async ({paste}) => setRows(tabularRows(convertText(paste)))); }
    const weekly = $('#weekly-form', base);
    if (weekly) { acceptClipboardTable(weekly); bindForm(weekly, async ({room, kind, group, paste}) => {
      let rows = convertText(paste);
      if (/^(교시|시간|시간대)?$/.test(rows[0]?.[0]?.trim() || '') && /월/.test(rows[0]?.[1] || '')) rows = rows.slice(1);
      const result = [];
      rows.forEach(row => {
        row.slice(1, 6).forEach((value, index) => {
          if (!value.trim()) return;
          const [label, purpose] = value.split('|').map(part => part.trim());
          const period = String(row[0] ?? '').trim();
          const range = period.split(/\s*[~–-]\s*/);
          result.push({room, kind, group: purpose ? label : group || '관리자', purpose: purpose || label, start: range[0], end: range[1] || range[0], days: ['월','화','수','목','금'][index]});
        });
      });
      if (!result.length || result.length > 500) throw new Error('시간표에서 1~500개의 수업 칸을 확인해 주세요.');
      setRows(result);
    }); }
    const documentForm=$('#booking-doc-form',base);
    if(documentForm){
      const controls=documentForm.elements;
      const picker=$('#booking-doc-file',documentForm);
      function changeType(){
        const type=controls.type.value, isPdf=type==='event';
        $('#booking-doc-dates',documentForm).hidden=isPdf;
        $('#booking-doc-month',documentForm).hidden=!isPdf;
        controls.from.required=controls.to.required=type==='fixed'&&!controls.term.value;
        picker.accept=isPdf?'.pdf':'.hwp,.hwpx';
        $('#booking-doc-help',documentForm).textContent=type==='fixed'?'전담 시간표에는 적용할 학기 또는 시작일·종료일을 지정해 주세요.':type==='after'?'적용일을 비워 두면 문서의 운영 기간을 읽습니다.':'표의 월과 일자, 행사명, 장소를 읽습니다. 이미지 PDF는 변환에 시간이 걸릴 수 있습니다.';
      }
      controls.type.onchange=changeType;
      controls.term.onchange=()=>{ const item=current.data.settings.terms.find(t=>t.id===controls.term.value); controls.from.value=item?.start??''; controls.to.value=item?.end??''; changeType(); };
      changeType();
      bindForm(documentForm,async data=>{
        const file=picker.files[0] || current.draft.documentFile;
        if(!file)throw new Error('원본 문서를 선택해 주세요.');
        if(data.type==='event'?!/\.pdf$/i.test(file.name):!/\.hwpx?$/i.test(file.name))throw new Error('선택한 문서 양식에 맞는 원본 파일을 선택해 주세요.');
        if(Boolean(data.from)!==Boolean(data.to)&&data.type!=='event')throw new Error('운영 기간을 직접 입력하려면 시작일과 종료일을 함께 선택해 주세요.');
        const draft=current.draft;
        const scope=current.data.settings.terms.find(t=>t.id===data.term);
        const progress=$('#booking-doc-progress',documentForm);
        const group=current.data.groups.find(g=>g.active&&g.id===data.group) || {id:'__admin__',label:'관리자',active:true};
        const config={rooms:current.data.rooms,groups:[...current.data.groups,{id:'__admin__',label:'관리자',active:true}],group:group.label,aliases:data.aliases,from:data.from||scope?.start,to:data.to||scope?.end};
        progress.textContent='원본 문서를 읽는 중입니다.';
        try {
          const rules=await import('./document-import-rules.mjs');
          let result;
          if(data.type==='event'){
            const {extractSchoolPdf}=await import('./school-calendar-pdf.mjs');
            const pdf=await extractSchoolPdf(file,data.month,message=>{progress.textContent=message;});
            draft.documentSource=pdf.entries;
            result=rules.readEvents(pdf.entries,config);
            result.notes.unshift(pdf.month+' 학교 일정 · 이미지 인식 '+pdf.scanned+'쪽');
            for(const page of pdf.unread)result.issues.push({place:'PDF '+page+'쪽',reason:'일정 표 구조를 찾지 못했습니다.'});
          }else{
            const {readHangul}=await import('./hangul-tables.mjs');
            const items=await readHangul(file);
            draft.documentSource=items;
            result=(data.type==='fixed'?rules.readFixed:rules.readAfter)(items,config);
          }
          if(current.page!=='imports'||current.draft!==draft||!documentForm.isConnected)return;
          if(result.rows.length>500)throw new Error('예약 후보가 500행을 넘었습니다. 원본을 기간 또는 특별실별로 나누어 주세요.');
          const {type,from,to,term,month,aliases}=data;
          draft.document={type,from:from||scope?.start,to:to||scope?.end,term,month,aliases,group:group.id};
          draft.documentFile=file;
          const report={name:file.name,count:result.rows.length,issues:result.issues,notes:result.notes};
          if(!result.rows.length){ draft.documentReport=report; draft.rows=[]; draft.preview=null; draw(); return; }
          setRows(result.rows,report);
        }finally{ if(progress.isConnected)progress.textContent=''; }
      });
    }
    const file = $('#import-file', base);
    if (file) file.onchange = async () => {
      const selected = file.files[0]; if (!selected) return;
      try { if (selected.size > 5_000_000) throw new Error('5 MB 이하 파일을 선택해 주세요.'); setRows(tabularRows(/\.xlsx$/i.test(selected.name) ? await readXlsx(selected) : convertText(await selected.text()))); }
      catch (error) { notify(error.message, true); file.value = ''; }
    };
    if (current.page === 'imports') base.oninput = event => {
      if (!event.target.closest('#import-settings, .exclusions, .import-table')) return;
      if (current.draft.preview) { current.draft.preview = null; $('.preview', base)?.remove(); }
    };
    else base.oninput = null;
    const period = $('#period-form', base);
    if (period) bindForm(period, async ({afterStart, afterEnd, afterStep}) => {
      const periods = $$('[data-period]', period).map(line => Object.fromEntries([['id', line.dataset.id], ...$$('input,select', line).map(control => [control.name, control.value])]));
      await mutate('periodsSave', {afterStart, afterEnd, afterStep: Number(afterStep), periods}, '시간대를 저장했습니다.');
    });
    const settings = $('#settings-form', base);
    if (settings) bindForm(settings, async data => {
      const terms = $$('[data-term]', settings).map(line => Object.fromEntries([['id', line.dataset.id], ...$$('input,select', line).map(control => [control.name, control.value])]));
      const numeric = key => Number(data[key]);
      const policy = Object.fromEntries(['userBooking', 'weekends', 'sameDay'].map(key => [key, Boolean(data[key])]).concat(['advance', 'maxMinutes', 'maxDaily', 'editBefore'].map(key => [key, numeric(key)])));
      await mutate('settingsSave', {title: data.title, year: data.year, access: data.access, auditDays: numeric('auditDays'), codeLength: numeric('codeLength'), sessionDays: numeric('sessionDays'), terms, policy}, '운영 설정을 저장했습니다.');
    });
    const exporter = $('#export-form', base);
    if (exporter) bindForm(exporter, async ({from, to, format}) => {
      const first = await rpc('adminExport', {from, to});
      const records = [...first.reservations];
      for (let page = 1; page * 1000 < first.total; page++) {
        const result = await rpc('adminExport', {from, to, page, version: first.version});
        records.push(...result.reservations);
      }
      const rows = [headers, ...records.map(item => [item.date, item.roomName, minuteText(item.start), minuteText(item.end), item.groupLabel, kinds[item.kind], item.purpose, item.status === 'active' ? '예약' : '취소'])];
      downloadRows(`special-room-${from}-${to}`, rows, format);
    });
    const restore = $('#restore-file', base);
    if (restore) restore.onchange = async () => {
      try {
        if (!restore.files[0]) return;
        if (restore.files[0].size > 4_000_000) throw new Error('백업 파일이 운영 요청 한도를 초과합니다.');
        const backup = JSON.parse(await restore.files[0].text());
        confirmPanel('백업 데이터 복구', `현재 운영 기록 ${useCount(current.data.totals.reservations)}을 백업의 예약 ${useCount(backup.data?.Reservations?.length ?? 0)}으로 교체합니다.`, '복구', () => mutate('restore', {backup, confirm: '복구'}, '백업을 복구했습니다.'));
      } catch (error) { notify(error.message, true); }
      restore.value = '';
    };
  }

  async function mutate(action, input, message) {
    const data = await rpc(action, input);
    $('#dialog').close(); notify(message); await reload();
    return data;
  }
  function downloadRows(name, rows, format) {
    if (format === 'xlsx') download(name + '.xlsx', makeXlsx(rows), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    else download(name + '.csv', stringifyCsv(rows), 'text/csv;charset=utf-8');
  }

  function roomEditor(room) {
    const old = Boolean(room);
    const defaultRoom = {days: [1, 2, 3, 4, 5], start: 510, end: 1060, maxMinutes: 0, active: true, icon: 'room'};
    const item = {...defaultRoom, ...room};
    const imageOptions = {'/assets/rooms/gym.jpg':'체육관','/assets/rooms/multipurpose.jpg':'다목적실','/assets/rooms/future-science.jpg':'미래형 과학실','/assets/rooms/science.jpg':'과학실','/assets/rooms/etiquette.jpg':'예절실','/assets/rooms/default.jpg':'공통 대체 이미지'};
    const selectedImage = roomImageFor(item);
    const popup = panel(old ? '특별실 설정' : '특별실 추가', `<form class="stack">${input('name', '특별실 이름', item.name, 'text', 'required maxlength="40"')}${input('description', '설명', item.description, 'text', 'maxlength="150"')}<div class="form-grid">${select('icon', '아이콘', Object.entries(roomIcons).map(([key, label]) => opt(key, label, item.icon)).join(''))}${select('image', '대표 이미지', Object.entries(imageOptions).map(([path, label]) => opt(path, label, selectedImage)).join(''))}</div><img class="room-image-preview" src="${esc(selectedImage)}" alt="선택한 대표 이미지 미리보기"><fieldset><legend>운영 요일</legend><div class="button-row">${days.map((day, index) => `<label class="toggle"><input type="checkbox" name="day" value="${index}" ${checked(item.days.includes(index))}> ${day}</label>`).join('')}</div></fieldset><div class="form-grid">${input('start', '운영 시작', minuteText(item.start), 'time', 'required')}${input('end', '운영 종료', minuteText(item.end), 'time', 'required')}${input('maxMinutes', '최대 예약 시간(분, 0은 학교 정책)', item.maxMinutes, 'number', 'min="0" max="1440"')}</div>${toggle('active', '운영 중', item.active)}${formError}<div class="dialog-actions">${old ? button('admin-roomDelete', '삭제·비활성화', {className: 'danger-soft'}) : ''}${submit()}</div></form>`);
    const imageSelect = $('select[name="image"]', popup), preview = $('.room-image-preview', popup); imageSelect.onchange = () => { preview.src = imageSelect.value; };
    bindForm($('form', popup), async (data, form) => { await mutate('roomSave', {...data, id: item.id, active: Boolean(data.active), maxMinutes: Number(data.maxMinutes), days: new FormData(form).getAll('day').map(Number)}, '특별실을 저장했습니다.'); });
    const remove = $('[data-action="admin-roomDelete"]', popup);
    if (remove) remove.onclick = async () => {
      try {
        const {count, references} = await rpc('roomImpact', {id: item.id});
        const word = references ? '비활성화' : '삭제';
        confirmPanel(`특별실 ${word}`, `${item.name}에 연결된 예약 기록은 ${useCount(count)}입니다.`, word, () => mutate('roomRemove', {id: item.id, confirm: word}, '특별실을 정리했습니다.'));
      } catch (error) { notify(error.message, true); }
    };
  }
  function groupEditor(group) {
    const popup = panel(group ? '사용자 설정' : '사용자 추가', `<form class="stack">${input('label', '표시 이름', group?.label, 'text', 'required maxlength="40" placeholder="예: 6학년 1반, 체육전담 1"')}${toggle('active', '사용 중', group?.active ?? true)}${formError}<div class="dialog-actions">${submit()}</div></form>`);
    bindForm($('form', popup), async data => mutate('groupSave', {label: data.label, id: group?.id, active: Boolean(data.active)}, '사용자를 저장했습니다.'));
  }
  function showCodes(issued) {
    if (!issued.length) return;
    const popup = panel('발급된 개인 접속 코드', `<div class="stack"><p>이 창에서 코드를 확인하거나 저장해 주세요.</p><div class="scroll-list">${issued.map(item => `<div class="admin-list-row"><strong>${esc(item.group)}</strong><code>${esc(item.code)}</code></div>`).join('')}</div><div class="dialog-actions">${button('admin-codeDownload', 'CSV 다운로드', {className: 'primary'})}</div></div>`);
    $('[data-action="admin-codeDownload"]', popup).onclick = () => downloadRows('access-codes', [['사용자', '접속 코드'], ...issued.map(item => [item.group, item.code])], 'csv');
  }
  function calendarEditor(item) {
    const activeDate = item?.start ?? today;
    const popup = panel(item ? '학사일정 수정' : '학사일정 추가', `<form class="stack">${input('label', '일정 이름', item?.label, 'text', 'required maxlength="60"')}${select('type', '유형', Object.entries(calendarTypes).map(([key, label]) => opt(key, label, item?.type)).join(''))}<div class="form-grid">${input('start', '시작일', activeDate, 'date', 'required')}${input('end', '종료일', item?.end ?? activeDate, 'date', 'required')}</div>${select('roomId', '적용 특별실', roomOpts(item?.roomId, true))}${formError}<div class="dialog-actions">${item ? button('admin-calendarRemove', '삭제', {className: 'danger-soft'}) : ''}${submit()}</div></form>`);
    bindForm($('form', popup), async fields => {
      const data = {...fields, id: item?.id};
      const result = await rpc('calendarSave', data);
      if (result.saved) { popup.close(); notify('학사일정을 저장했습니다.'); await reload(); return; }
      confirmPanel('영향 받는 기존 예약', `${useCount(result.impact)}이 일정과 겹칩니다. ${result.examples.map(row => `${row.date} ${row.purpose}`).join(', ')}. 기존 예약은 예약 관리에서 변경할 수 있습니다.`, '', () => mutate('calendarSave', {...data, confirm: true}, '학사일정을 저장했습니다.'));
    });
    const remove = $('[data-action="admin-calendarRemove"]', popup);
    if (remove) remove.onclick = () => confirmPanel('학사일정 삭제', `‘${item.label}’ 일정을 삭제합니다.`, '삭제', () => mutate('calendarRemove', {id: item.id, confirm: '삭제'}, '일정을 삭제했습니다.'));
  }

  let dragged = '';
  base.ondragstart = event => { dragged = event.target.closest('.room-manage')?.dataset.id || ''; if (dragged) event.dataTransfer.setData('text/plain', dragged); };
  base.ondragover = event => { if (dragged && event.target.closest('.room-manage')) event.preventDefault(); };
  base.ondragend = () => { dragged = ''; };
  base.ondrop = async event => {
    const id = event.target.closest('.room-manage')?.dataset.id;
    if (!dragged || !id || id === dragged) return;
    event.preventDefault();
    const ids = sortedRoomIds(), index = ids.indexOf(id);
    ids.splice(ids.indexOf(dragged), 1); ids.splice(index, 0, dragged);
    try { await mutate('roomOrder', {ids}, '특별실 순서를 저장했습니다.'); } catch (error) { notify(error.message, true); }
  };
  function sortedRoomIds() { return [...current.data.rooms].sort((a, b) => a.order - b.order).map(room => room.id); }
  async function commit(strategy, confirm) {
    const draft = current.draft;
    if (current.busy || !draft.preview) return;
    current.busy = true; draw();
    try {
      const result = await rpc('importCommit', {rows: draft.rows, options: draft.options, batchId: draft.batchId, stamp: draft.preview.stamp, operation: draft.operation, strategy, confirm});
      $('#dialog').close();
      notify(result.retried ? `이미 완료된 작업입니다. 저장 ${useCount(result.saved)}` : `일괄 예약 ${useCount(result.saved)}을 저장했습니다.`);
      current.draft = newDraft();
    } catch (error) {
      if (error.code === 'STALE') draft.preview = null;
      throw error;
    } finally { current.busy = false; await reload(); }
  }
  base.onclick = async event => {
    const control = event.target.closest('[data-action^="admin-"]');
    if (!control || control.disabled) return;
    const {action, id, op, dir, line} = control.dataset;
    try {
      switch (action) {
        case 'admin-page': current.page = id; await reload(); break;
        case 'admin-logout': await rpc('logout', {role: 'admin'}); await onSignOut(); break;
        case 'admin-pageprev': case 'admin-pagenext': current.query.page += action === 'admin-pageprev' ? -1 : 1; await reload(); break;
        case 'admin-book': bookingPanel({date: today}, editOptions()); break;
        case 'admin-detail': detailPanel(byId(current.data.reservations, id), editOptions()); break;
        case 'admin-bulk': {
          const ids = $$('[name="reservation"]:checked', base).map(item => item.value);
          if (!ids.length) throw new Error('취소할 예약을 선택해 주세요.');
          confirmPanel('선택 예약 취소', `선택한 예약 ${useCount(ids.length)}을 취소합니다.`, '취소', () => mutate('bulkCancel', {ids, confirm: '취소'}, '선택한 예약을 취소했습니다.')); break;
        }
        case 'admin-roomEdit': roomEditor(byId(current.data.rooms, id)); break;
        case 'admin-roomMove': { const ids = sortedRoomIds(), index = ids.indexOf(id); ids.splice(index, 1); ids.splice(index + Number(dir), 0, id); await mutate('roomOrder', {ids}, '특별실 순서를 저장했습니다.'); break; }
        case 'admin-periodAdd': $('#period-lines', base).insertAdjacentHTML('beforeend', periodLine()); break;
        case 'admin-termAdd': $('#term-lines', base).insertAdjacentHTML('beforeend', termLine()); break;
        case 'admin-removeLine': control.closest(`[data-${line}]`).remove(); break;
        case 'admin-groupEdit': groupEditor(byId(current.data.groups, id)); break;
        case 'admin-classes': {
          const popup = panel('학급 목록 자동 생성', `<form class="stack"><div class="form-grid">${Array.from({length: 6}, (_, index) => input(`grade${index}`, `${index + 1}학년 학급 수`, 0, 'number', 'required min="0" max="30"')).join('')}</div>${formError}<div class="dialog-actions">${submit('학급 생성')}</div></form>`);
          bindForm($('form', popup), async data => mutate('createClasses', {counts: Object.values(data).map(Number)}, '학급 목록을 저장했습니다.')); break;
        }
        case 'admin-codes': {
          const popup = panel('개인 접속 코드 발급', `<form class="stack"><fieldset><legend>사용자 선택</legend><div class="button-row code-select-actions"><button type="button" class="btn small" data-code-select="all">전체 선택</button><button type="button" class="btn small" data-code-select="none">전체 해제</button></div><div class="scroll-list">${current.data.groups.filter(item => item.active).map(item => `<label class="toggle"><input type="checkbox" name="group" value="${esc(item.id)}"> ${esc(item.label)}</label>`).join('')}</div></fieldset><div class="form-grid">${input('count', '사용자당 발급 개수', 1, 'number', 'required min="1" max="10"')}${input('length', '코드 자릿수', current.data.settings.codeLength, 'number', 'required min="6" max="12"')}</div>${formError}<div class="dialog-actions">${submit('코드 발급')}</div></form>`);
          $$('[data-code-select]', popup).forEach(control => { control.onclick = () => $$('input[name="group"]', popup).forEach(item => { item.checked = control.dataset.codeSelect === 'all'; }); });
          bindForm($('form', popup), async ({count, length}, form) => {
            const result = await mutate('issueCodes', {groupIds: new FormData(form).getAll('group'), count: Number(count), length: Number(length)}, '접속 코드를 발급했습니다.'); showCodes(result.issued);
          }); break;
        }
        case 'admin-codeAction': confirmPanel('접속 코드 관리', `${control.textContent.trim()} 작업을 진행하면 해당 코드의 기존 세션이 종료됩니다.`, '', async () => { const result = await mutate('userAction', {id, operation: op}, '접속 코드를 관리했습니다.'); showCodes(result.issued); }); break;
        case 'admin-calendarEdit': calendarEditor(byId(current.data.calendar, id)); break;
        case 'admin-template': downloadRows('batch-booking-template', [importHeaders, [current.data.rooms.find(item => item.active)?.name ?? '체육관', '고정 수업', '월', '1교시', '2교시', current.data.groups.find(item => item.active)?.label ?? '6학년 1반', '체육 수업', '매주', today, addDays(today, 30), '']], id); break;
        case 'admin-importMode': readImportSettings(); current.draft.mode = id; draw(); break;
        case 'admin-importReset': current.draft = newDraft(); draw(); break;
        case 'admin-importAdd': readImportSettings(); if (current.draft.rows.length >= 500) throw new Error('최대 500행을 입력할 수 있습니다.'); current.draft.rows.push(newRow()); current.draft.preview = null; draw(); break;
        case 'admin-importRemove': readImportSettings(); current.draft.rows.splice(Number(id), 1); current.draft.preview = null; draw(); break;
        case 'admin-applyRoomMatches': {
          const choices = $$('[data-room-match]', base);
          if (choices.some(item => !item.value)) throw new Error('모든 장소에 특별실 또는 ‘등록하지 않음’을 선택해 주세요.');
          const mappings = choices.map(item => {
            const issue=current.draft.documentReport.issues.find(issue=>issue.place===item.dataset.source);
            const source=current.draft.document.type==='after' ? issue.detail : item.dataset.source;
            return `${source} = ${item.value}`;
          });
          current.draft.document ??= {};
          const existing = String(current.draft.document.aliases || '').split(/\r?\n/).filter(Boolean);
          current.draft.document.aliases = [...new Set([...existing, ...mappings])].join('\n');
          const draft=current.draft, doc=draft.document;
          const rules=await import('./document-import-rules.mjs');
          const config={rooms:current.data.rooms,groups:current.data.groups,group:current.data.groups.find(g=>g.id===doc.group)?.label||'관리자',aliases:doc.aliases,from:doc.from,to:doc.to};
          const result=(doc.type==='event'?rules.readEvents:doc.type==='after'?rules.readAfter:rules.readFixed)(draft.documentSource,config);
          setRows(result.rows,{name:draft.documentFile.name,count:result.rows.length,issues:result.issues,notes:result.notes});
          notify('특별실 연결을 확인했습니다. 검증 미리보기로 진행해 주세요.');
          break;
        }
        case 'admin-dropPreview': current.draft.preview = null; draw(); break;
        case 'admin-preview': {
          if (current.busy) break;
          readImportSettings(); const draft = current.draft; draft.preview = null; current.busy = true; draw();
          try { draft.preview = await rpc('importPreview', {rows: draft.rows, options: draft.options, batchId: draft.batchId}); }
          finally { current.busy = false; draw(); }
          break;
        }
        case 'admin-commit': if (id === 'replace') confirmPanel('기존 예약 대체', `충돌 ${useCount(current.draft.preview.conflictCount)}의 기존 예약을 취소하고 새 예약을 등록합니다.`, '대체', () => commit('replace', '대체')); else await commit(id); break;
        case 'admin-batchEdit': {
          const data = await rpc('adminData', {from: today, to: today, batchId: id});
          const batch = byId(data.batches, id);
          if (!batch?.input) throw new Error('일괄 작업의 원본 행을 읽을 수 없습니다.');
          current.page = 'imports'; current.draft = {...newDraft(), ...batch.input, batchId: id}; draw(); break;
        }
        case 'admin-batchCancel': {
          const batch = byId(current.data.batches, id);
          confirmPanel('일괄 예약 취소', `이 작업에 연결된 예약을 모두 취소합니다. 최초 등록 ${useCount(batch.count)}`, '취소', () => mutate('cancelBatch', {id, confirm: '취소'}, '일괄 예약을 취소했습니다.')); break;
        }
        case 'admin-backup': download('special-room-backup.json', JSON.stringify(await rpc('backup')), 'application/json'); break;
        case 'admin-newYear': {
          const popup = panel('새 학년도 설정 복사', `<form class="stack"><p>교시와 특별실 설정을 이어서 사용합니다. 기존 날짜별 예약은 해당 날짜에 보관됩니다.</p>${input('year', '새 학년도', Number(current.data.settings.year || today.slice(0, 4)) + 1, 'text', 'required pattern="20[0-9]{2}"')}${formError}<div class="dialog-actions">${submit('복사')}</div></form>`);
          bindForm($('form', popup), async ({year}) => mutate('newYear', {year, confirm: '학년도 변경'}, '새 학년도 설정을 복사했습니다.')); break;
        }
        case 'admin-reset': confirmPanel('전체 데이터 초기화', `예약 ${useCount(current.data.totals.reservations)}, 특별실 ${current.data.rooms.length}실, 사용자 ${current.data.groups.length}개가 초기화됩니다.`, '초기화', () => mutate('reset', {confirm: '초기화'}, '학교 데이터를 초기화했습니다.')); break;
        case 'admin-revokeAdmins': confirmPanel('전체 관리자 세션 종료', '현재 브라우저를 포함해 모든 관리자 세션이 종료됩니다.', '세션 종료', async () => { await rpc('revokeAdmins', {confirm: '세션 종료'}); $('#dialog').close(); await onSignOut(); }); break;
      }
    } catch (error) { notify(error.message, true); }
  };
  await reload();
  return reload;
}

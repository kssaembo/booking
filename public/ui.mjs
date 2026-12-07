const paths = {
  grid: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 15h2m4 0h2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m16 16 4 4"/>',
  settings: '<circle cx="12" cy="12" r="2.5"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2.2 2.2m9.6 9.6L19 19M5 19l2.2-2.2m9.6-9.6L19 5"/><circle cx="12" cy="12" r="7"/>',
  left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>', down: '<path d="m6 9 6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>',
  heart: '<path d="M20.8 8.6c0 4.2-8.8 9.8-8.8 9.8S3.2 12.8 3.2 8.6a4.6 4.6 0 0 1 8.8-1.8 4.6 4.6 0 0 1 8.8 1.8Z"/>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M5.5 6a7 7 0 0 1 0 12m13-12a7 7 0 0 0 0 12"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
  spark: '<path d="M12 2c.9 6 4 9.1 10 10-6 .9-9.1 4-10 10-.9-6-4-9.1-10-10 6-.9 9.1-4 10-10Z"/>',
  flask: '<path d="M9 3h6m-5 0v6l-6 9a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3l-6-9V3M7 15h10"/>',
  leaf: '<path d="M6 19c-5-5 0-13 14-15-1 13-6 18-12 15m-3 2 9-9"/>',
  music: '<path d="M9 18V5l11-2v13M9 7l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/>',
  book: '<path d="M3 5h5a4 4 0 0 1 4 4v12a5 5 0 0 0-4-2H3zm18 0h-5a4 4 0 0 0-4 4v12a5 5 0 0 1 4-2h5z"/>',
  screen: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 17v4m-4 0h8"/>',
  art: '<path d="M15 3c5 1 8 7 5 10-2 2-5 0-6 2s2 4-1 6C7 23 2 17 3 11S9 2 15 3Z"/><path d="M8 10h.01M13 7h.01M17 10h.01M7 15h.01"/>',
  room: '<path d="M4 21h16M6 21V4h12v17m-4-9h.01"/>',
  user: '<circle cx="12" cy="8" r="3"/><path d="M5 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M15 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>', upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v4h16v-4"/>',
  check: '<path d="m4 12 5 5L20 6"/>', list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'
  ,pin: '<path d="M12 22s7-6.1 7-13a7 7 0 1 0-14 0c0 6.9 7 13 7 13Z"/><circle cx="12" cy="9" r="2.3"/>'
  ,flag: '<path d="M5 22V4m0 0h10l-1.5 3L17 10H5"/>'
  ,sun: '<path d="M4 18h16M6 18a6 6 0 0 1 12 0M12 4v3M4.9 9l2.2 2.2M19.1 9l-2.2 2.2"/>'
  ,ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>'
  ,alert: '<path d="M10.3 3.7 2.5 18a2 2 0 0 0 1.8 3h15.4a2 2 0 0 0 1.8-3L13.7 3.7a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/>'
  ,usercheck: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a5 5 0 0 1 5-5h2m4 4 2 2 4-5"/>'
  ,building: '<path d="M3 21h18M5 21V7l7-4 7 4v14M9 10h.01M15 10h.01M9 14h.01M15 14h.01M10 21v-3h4v3"/>'
  ,swap: '<path d="m7 7 3-3 3 3M10 4v12m7 1-3 3-3-3m3 3V8"/>'
};
export const icon = (name, size = 19) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? paths.room}</svg>`;
export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[char]);
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const opt = (value, label, selected) => `<option value="${esc(value)}" ${String(value) === String(selected) ? 'selected' : ''}>${esc(label)}</option>`;
export const checked = selected => selected ? 'checked' : '';
export const pill = (label, color = '') => `<span class="pill ${color}">${esc(label)}</span>`;
export const empty = message => `<div class="empty">${esc(message)}</div>`;
export const values = form => Object.fromEntries(new FormData(form));
export const button = (action, label, {glyph = '', attrs = '', className = ''} = {}) => `<button type="button" data-action="${action}" class="btn ${className}" ${label && !attrs.includes('aria-label=') ? `aria-label="${esc(label)}" title="${esc(label)}"` : ''} ${attrs}>${glyph ? icon(glyph, 17) : ''}${label ? `<span>${esc(label)}</span>` : ''}</button>`;
export const input = (name, label, value = '', type = 'text', attrs = '') => `<label class="field"><span>${esc(label)}</span><input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
export const select = (name, label, options, attrs = '') => `<label class="field"><span>${esc(label)}</span><select name="${name}" ${attrs}>${options}</select></label>`;
export const toggle = (name, label, active) => `<label class="toggle"><input name="${name}" type="checkbox" ${checked(active)}> ${esc(label)}</label>`;
export function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], {type}));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export async function rpc(action, input = {}) {
  const result = await fetch('/api/rpc', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({action, input})});
  let json;
  try { json = await result.json(); } catch { throw new Error('예약 서버의 응답을 확인할 수 없습니다.'); }
  if (!json.ok) throw Object.assign(new Error(json.message), {code: json.code});
  return json.data;
}
let timer;
export function notify(message, error = false) {
  const target = $('#toast');
  target.textContent = message;
  target.className = error ? 'shown error' : 'shown';
  clearTimeout(timer);
  timer = setTimeout(() => { target.className = ''; }, 4300);
}
export function panel(title, html, className = '') {
  const dialog = $('#dialog');
  dialog.className = className;
  dialog.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${esc(title)}</h2><button type="button" class="icon-button" data-action="close" aria-label="닫기">${icon('close')}</button></div><div class="dialog-body">${html}</div>`;
  if (!dialog.open) dialog.showModal();
  return dialog;
}
export function bindForm(form, handler) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = event.submitter ?? $('button[type="submit"]', form);
    if (submit?.disabled) return;
    if (submit) submit.disabled = true;
    const error = $('[data-form-error]', form);
    if (error) { error.hidden = true; error.textContent = ''; }
    try { await handler(values(form), form); }
    catch (e) {
      if (error) { error.textContent = e.message; error.hidden = false; }
      else notify(e.message, true);
    } finally { if (submit) submit.disabled = false; }
  });
}
export const formError = '<div class="form-error" data-form-error role="alert" hidden></div>';
export const submit = (label = '저장', cls = 'primary') => `<button class="btn ${cls}" type="submit">${esc(label)}</button>`;

export function confirmPanel(title, message, word, handler) {
  const dialog = panel(title, `<form class="stack"><p>${esc(message)}</p>${word ? input('word', `확인 문구 ‘${word}’`, '', 'text', 'required autocomplete="off"') : ''}${formError}<div class="dialog-actions">${button('close', '돌아가기')}${submit('확인', 'danger')}</div></form>`);
  bindForm($('form', dialog), async data => {
    if (word && data.word !== word) throw new Error('확인 문구를 그대로 입력해 주세요.');
    await handler();
  });
}

function doGet() {
  return jsonResponse_({ok: false, code: 'FORBIDDEN', message: '서명된 서버 요청이 필요합니다.'});
}

function doPost(e) {
  try {
    var secret = PropertiesService.getScriptProperties().getProperty('RPC_SECRET');
    if (!secret || secret.length < 32 || !e.postData || e.postData.contents.length > 4300000) throw new AppError('FORBIDDEN', '요청을 검증할 수 없습니다.');
    var envelope = JSON.parse(e.postData.contents);
    var now = Date.now();
    if (!Number.isInteger(envelope.time) || Math.abs(now - envelope.time) > 120000 || typeof envelope.body !== 'string' || !/^[a-f0-9]{32}$/.test(envelope.nonce || '') || !constantEqual_(hmac_(envelope.time + '\n' + envelope.nonce + '\n' + envelope.body, secret), envelope.sig)) throw new AppError('FORBIDDEN', '요청을 검증할 수 없습니다.');
    var request = JSON.parse(envelope.body);
    var writing = isWriteAction(request.action);
    var lock = writing ? LockService.getScriptLock() : null;
    if (lock && !lock.tryLock(15000)) throw new AppError('BUSY', '다른 예약을 저장하고 있습니다. 잠시 후 다시 시도해 주세요.');
    try {
      if (writing) {
        var cache = CacheService.getScriptCache();
        var nonceKey = 'rpc:' + envelope.nonce;
        if (cache.get(nonceKey)) throw new AppError('FORBIDDEN', '이미 처리한 서버 요청입니다.');
        cache.put(nonceKey, '1', 240);
      }
      var store = readSheets_();
      var properties = PropertiesService.getScriptProperties();
      var pepper = properties.getProperty('PIN_PEPPER');
      if (!pepper || pepper.length < 32) throw new Error('PIN_PEPPER is missing');
      var result = processAction(store.state, request, {now: Date.now(), id: function() { return Utilities.getUuid(); },
        pin: function(length) { return createPin_(length, pepper); }, keyed: function(text) { return hmac_(text, pepper); },
        hash: digest_, same: constantEqual_, accessReady: request.auth.accessReady});
      if (writing) writeSheets_(store);
      if (result.error) return jsonResponse_({ok: false, code: result.error, message: result.message});
      return jsonResponse_({ok: true, data: result});
    } finally { if (lock) lock.releaseLock(); }
  } catch (error) {
    if (!(error instanceof AppError)) console.error('Reservation backend error: ' + (error.name || 'Error'));
    return jsonResponse_({ok: false, code: error instanceof AppError ? error.code : 'SERVER', message: error instanceof AppError ? error.message : '스프레드시트 연결 또는 저장에 실패했습니다. 운영 설정을 확인해 주세요.'});
  }
}

function initializeSchool() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var properties = PropertiesService.getScriptProperties();
    var bookId = properties.getProperty('SPREADSHEET_ID');
    if (!bookId || (properties.getProperty('RPC_SECRET') || '').length < 32 || (properties.getProperty('PIN_PEPPER') || '').length < 32) throw new Error('SPREADSHEET_ID, RPC_SECRET, PIN_PEPPER를 스크립트 속성에 지정하세요.');
    var book = SpreadsheetApp.openById(bookId);
    var initial = emptyState(Utilities.getUuid());
    var ids = {};
    for (var name of tables) {
      var sheet = book.getSheetByName(name) || book.insertSheet(name);
      if (sheet.getLastRow() === 0) {
        sheet.getRange(1, 1, 1, 2).setValues([['ID', 'JSON']]);
        if (initial[name].length) {
          var rows = initial[name].map(function(item) { return [item.id, JSON.stringify(item)]; });
          sheet.getRange(2, 1, rows.length, 2).setValues(rows);
        }
        sheet.setFrozenRows(1);
      } else if (sheet.getRange('A1').getValue() !== 'ID') throw new Error(name + ' 탭의 기존 데이터를 확인해 주세요.');
      ids[name] = sheet.getSheetId();
      if (['Users', 'Sessions', 'LoginLimits'].indexOf(name) >= 0) sheet.hideSheet();
    }
    book.setSpreadsheetTimeZone('Asia/Seoul');
    SpreadsheetApp.flush();
    properties.setProperty('TABLE_IDS', JSON.stringify(ids));
    console.log('특별실 예약 저장소가 준비되었습니다.');
  } finally { lock.releaseLock(); }
}

function readSheets_() {
  var properties = PropertiesService.getScriptProperties();
  var id = properties.getProperty('SPREADSHEET_ID');
  var ids = JSON.parse(properties.getProperty('TABLE_IDS') || '{}');
  if (!id || Object.keys(ids).length !== tables.length) throw new Error('Run initializeSchool first');
  var result = Sheets.Spreadsheets.Values.batchGet(id, {ranges: tables.map(function(name) { return "'" + name + "'!A2:Z"; }), valueRenderOption: 'UNFORMATTED_VALUE'});
  var state = {}, before = {};
  tables.forEach(function(name, index) {
    var rows = result.valueRanges[index].values || [];
    before[name] = new Map();
    state[name] = [];
    rows.forEach(function(row, rowIndex) {
      if (!row[0]) return;
      var payload = row.slice(1).join('');
      var parsed = JSON.parse(payload);
      if (parsed.id !== row[0] || before[name].has(parsed.id)) throw new Error('Invalid sheet row');
      before[name].set(parsed.id, {row: rowIndex + 1, payload: payload, width: row.length});
      state[name].push(parsed);
    });
  });
  if (state.Settings.length !== 1) throw new Error('Missing settings');
  return {id: id, ids: ids, state: state, before: before};
}

function writeSheets_(store) {
  var requests = [];
  function rowData(values) {
    return {values: values.map(function(value) { return {userEnteredValue: {stringValue: value}}; })};
  }
  for (var name of tables) {
    var sheetId = store.ids[name], before = store.before[name], appended = [], changed = new Map();
    for (var item of store.state[name]) {
      var prior = before.get(item.id), payload = JSON.stringify(item);
      if (!prior || prior.payload !== payload) {
        var segments = [];
        for (var start = 0; start < payload.length; start += 16000) segments.push(payload.slice(start, start + 16000));
        if (segments.length > 25) throw new AppError('INVALID', '단일 기록이 너무 큽니다. 작업 범위를 나누어 주세요.');
        var values = [item.id].concat(segments);
        if (prior) {
          while (values.length < prior.width) values.push('');
          changed.set(prior.row, rowData(values));
        } else appended.push(rowData(values));
      }
      before.delete(item.id);
    }
    if (appended.length) requests.push({appendCells: {sheetId: sheetId, rows: appended, fields: 'userEnteredValue'}});
    function groups(indices, makeRequest) {
      var from = -2, last = -2, rows = [];
      for (var index of indices.sort(function(a, b) { return a - b; })) {
        if (index !== last + 1 && rows.length) { requests.push(makeRequest(from, rows, last)); rows = []; }
        if (!rows.length) from = index;
        rows.push(changed.get(index)); last = index;
      }
      if (rows.length) requests.push(makeRequest(from, rows, last));
    }
    groups(Array.from(changed.keys()), function(from, rows) {
      return {updateCells: {start: {sheetId: sheetId, rowIndex: from, columnIndex: 0}, rows: rows, fields: 'userEnteredValue'}};
    });
    // Delete only obsolete tab records, bottom to top so row coordinates remain stable.
    var removed = [];
    groups(Array.from(before.values(), function(item) { return item.row; }), function(from, rows, last) {
      removed.push({deleteDimension: {range: {sheetId: sheetId, dimension: 'ROWS', startIndex: from, endIndex: last + 1}}});
      return null;
    });
    requests.push.apply(requests, removed.reverse());
  }
  var batch = {requests: requests.filter(Boolean)};
  if (batch.requests.length) Sheets.Spreadsheets.batchUpdate(batch, store.id);
}

function createPin_(length, secret) {
  var digits = '';
  while (digits.length < length) {
    var random = hmac_('issue:' + Utilities.getUuid() + ':' + Utilities.getUuid(), secret);
    for (var i = 0; i < random.length && digits.length < length; i += 2) {
      var byte = parseInt(random.slice(i, i + 2), 16);
      if (byte < 250) digits += String(byte % 10);
    }
  }
  return digits;
}
function hex_(bytes) { return bytes.map(function(byte) { return ('0' + (byte & 255).toString(16)).slice(-2); }).join(''); }
function hmac_(text, key) { return hex_(Utilities.computeHmacSha256Signature(text, key, Utilities.Charset.UTF_8)); }
function digest_(text) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)); }
function constantEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function jsonResponse_(value) { return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON); }

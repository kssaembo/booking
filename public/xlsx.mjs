const utf8 = new TextEncoder(), decoder = new TextDecoder();
const encode = text => utf8.encode(text);
const xmlEsc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'})[char]).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ -1) >>> 0;
}
function zip(files) {
  const chunks = [], directory = [];
  let offset = 0, directorySize = 0;
  for (const [name, content] of Object.entries(files)) {
    const filename = encode(name), bytes = encode(content), checksum = crc32(bytes);
    const local = new Uint8Array(30 + filename.length), header = new DataView(local.buffer);
    header.setUint32(0, 0x04034b50, true); header.setUint16(4, 20, true); header.setUint16(6, 0x800, true); header.setUint32(14, checksum, true);
    header.setUint32(18, bytes.length, true); header.setUint32(22, bytes.length, true); header.setUint16(26, filename.length, true); local.set(filename, 30);
    const central = new Uint8Array(46 + filename.length), entry = new DataView(central.buffer);
    entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true); entry.setUint16(8, 0x800, true);
    entry.setUint32(16, checksum, true); entry.setUint32(20, bytes.length, true); entry.setUint32(24, bytes.length, true); entry.setUint16(28, filename.length, true); entry.setUint32(42, offset, true); central.set(filename, 46);
    chunks.push(local, bytes); directory.push(central); offset += local.length + bytes.length; directorySize += central.length;
  }
  const end = new Uint8Array(22), footer = new DataView(end.buffer);
  footer.setUint32(0, 0x06054b50, true); footer.setUint16(8, directory.length, true); footer.setUint16(10, directory.length, true); footer.setUint32(12, directorySize, true); footer.setUint32(16, offset, true);
  return new Blob([...chunks, ...directory, end], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
const documentRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export function makeXlsx(rows) {
  const worksheet = rows.map((row, index) => `<row r="${index + 1}">${row.map((value, column) => `<c r="${String.fromCharCode(65 + column)}${index + 1}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(value)}</t></is></c>`).join('')}</row>`).join('');
  return zip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels': `<Relationships xmlns="${relationships}"><Relationship Id="rId1" Type="${documentRel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${documentRel}"><sheets><sheet name="특별실 예약" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${relationships}"><Relationship Id="rId1" Type="${documentRel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${main}"><sheetData>${worksheet}</sheetData></worksheet>`
  });
}

export async function readXlsx(file) {
  if (file.size > 5_000_000) throw new Error('XLSX는 5 MB 이하로 나누어 업로드해 주세요.');
  const buffer = await file.arrayBuffer(), view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= Math.max(0, buffer.byteLength - 65557) && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || end < buffer.byteLength - 65557) throw new Error('XLSX 압축 형식을 읽을 수 없습니다.');
  const entryCount = view.getUint16(end + 10, true);
  let cursor = view.getUint32(end + 16, true);
  const entries = new Map();
  for (let i = 0; i < entryCount; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) throw new Error('XLSX 파일이 손상되었습니다.');
    const nameLength = view.getUint16(cursor + 28, true), extraLength = view.getUint16(cursor + 30, true), commentLength = view.getUint16(cursor + 32, true);
    const name = decoder.decode(new Uint8Array(buffer, cursor + 46, nameLength));
    entries.set(name, {method: view.getUint16(cursor + 10, true), size: view.getUint32(cursor + 20, true), length: view.getUint32(cursor + 24, true), local: view.getUint32(cursor + 42, true)});
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  async function extract(name) {
    const entry = entries.get(name);
    if (!entry) return '';
    if (entry.length > 4_000_000 || ![0, 8].includes(entry.method)) throw new Error('지원 범위를 초과한 XLSX 파일입니다.');
    const start = entry.local + 30 + view.getUint16(entry.local + 26, true) + view.getUint16(entry.local + 28, true);
    const blob = new Blob([new Uint8Array(buffer, start, entry.size)]);
    if (!entry.method) return blob.text();
    const reader = blob.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    let length = 0; const chunks = [];
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 4_000_000) { await reader.cancel(); throw new Error('워크시트가 너무 큽니다.'); }
      chunks.push(value);
    }
    return new Blob(chunks).text();
  }
  function parse(source) {
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('스프레드시트 XML을 읽을 수 없습니다.');
    return doc;
  }
  const workbook = parse(await extract('xl/workbook.xml'));
  const sheet = workbook.querySelector('sheet');
  const rels = parse(await extract('xl/_rels/workbook.xml.rels'));
  const id = sheet?.getAttributeNS(documentRel, 'id') ?? sheet?.getAttribute('r:id');
  const target = [...rels.getElementsByTagName('Relationship')].find(item => item.getAttribute('Id') === id)?.getAttribute('Target');
  if (!target || !/^(?:\/xl\/)?(?:worksheets\/)[A-Za-z0-9_-]+\.xml$/.test(target)) throw new Error('첫 번째 워크시트를 확인해 주세요.');
  const doc = parse(await extract(target.startsWith('/') ? target.slice(1) : 'xl/' + target));
  const sharedXml = await extract('xl/sharedStrings.xml');
  const strings = sharedXml ? [...parse(sharedXml).getElementsByTagName('si')].map(cell => [...cell.getElementsByTagName('t')].map(text => text.textContent).join('')) : [];
  const stylesXml = await extract('xl/styles.xml');
  const styles = stylesXml ? parse(stylesXml) : null;
  const formats = new Map(styles ? [...styles.getElementsByTagName('numFmt')].map(item => [Number(item.getAttribute('numFmtId')), item.getAttribute('formatCode')]) : []);
  const cells = styles?.getElementsByTagName('cellXfs')[0]?.children ?? [];
  const epoch = workbook.querySelector('workbookPr')?.getAttribute('date1904') === '1' ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const rows = [];
  for (const row of doc.getElementsByTagName('row')) {
    const result = [];
    for (const cell of row.getElementsByTagName('c')) {
      const reference = cell.getAttribute('r')?.match(/^([A-Z]+)\d+$/)?.[1] ?? '';
      const index = reference ? [...reference].reduce((acc, char) => acc * 26 + char.charCodeAt(0) - 64, 0) - 1 : result.length;
      if (index > 40) continue;
      if (cell.getElementsByTagName('f').length) throw new Error('수식 셀은 값으로 붙여넣은 뒤 업로드해 주세요.');
      const raw = cell.getElementsByTagName('v')[0]?.textContent ?? '';
      const type = cell.getAttribute('t');
      if (type === 's') result[index] = strings[Number(raw)] ?? '';
      else if (type === 'inlineStr') result[index] = [...cell.getElementsByTagName('t')].map(item => item.textContent).join('');
      else if (raw && /^-?\d+([.]\d+)?$/.test(raw) && type !== 'str') {
        const value = Number(raw);
        const format = Number(cells[Number(cell.getAttribute('s'))]?.getAttribute('numFmtId'));
        const custom = formats.get(format) ?? '';
        if ((format >= 14 && format <= 17) || format === 22 || /y{2,}|d{2,}/i.test(custom)) result[index] = new Date(epoch + Math.floor(value) * 86400000).toISOString().slice(0, 10);
        else if ((format >= 18 && format <= 21) || (format >= 45 && format <= 47) || /h+.*m|m+.*s/i.test(custom)) {
          const minutes = Math.round((value % 1) * 1440);
          result[index] = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
        } else result[index] = raw;
      } else result[index] = raw;
    }
    if (result.some(value => String(value ?? '').trim())) rows.push(Array.from(result, value => value ?? ''));
    if (rows.length > 501) throw new Error('한 번에 원본 데이터 500행까지 올릴 수 있습니다.');
  }
  return rows;
}

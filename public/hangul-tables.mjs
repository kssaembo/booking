// Container limits apply before and during decoding of untrusted documents.
const limit = 12 * 1024 * 1024;
const FREE = 0xffffffff, END = 0xfffffffe;
const utf16 = new TextDecoder('utf-16le'), utf8 = new TextDecoder();

export async function inflate(bytes) {
  const chunks = [];
  let total = 0;
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) throw new Error('문서 본문이 너무 큽니다.');
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

function cfbStreams(buffer) {
  const view = new DataView(buffer);
  const u32 = offset => view.getUint32(offset, true);
  const u16 = offset => view.getUint16(offset, true);
  if (buffer.byteLength < 512 || u32(0) !== 0xe011cfd0 || u32(4) !== 0xe11ab1a1) throw new Error('HWP 5.x 파일을 선택해 주세요.');
  const shift = u16(30), miniShift = u16(32);
  if (![9, 12].includes(shift) || miniShift !== 6 || u16(28) !== 0xfffe) throw new Error('지원하지 않는 HWP 저장 형식입니다.');
  const size = 1 << shift, miniSize = 1 << miniShift;
  const sectorCount = Math.floor(buffer.byteLength / size) - 1;
  const sector = id => {
    if (id >= sectorCount) throw new Error('HWP 내부 구조가 손상되었습니다.');
    return new Uint8Array(buffer, (id + 1) * size, size);
  };
  const words = bytes => {
    const sec = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return Array.from({length: bytes.byteLength / 4}, (_, i) => sec.getUint32(i * 4, true));
  };
  const fatSectors = Array.from({length:109}, (_, i) => u32(76 + i * 4)).filter(id => id !== FREE);
  let next = u32(68);
  const diffSeen = new Set();
  while (next !== END && next !== FREE) {
    if (diffSeen.has(next) || diffSeen.size >= u32(72)) throw new Error('HWP 섹터 목록이 손상되었습니다.');
    diffSeen.add(next);
    const ids = words(sector(next));
    next = ids.pop();
    fatSectors.push(...ids.filter(id => id !== FREE));
  }
  if (fatSectors.length !== u32(44)) throw new Error('HWP 할당표가 손상되었습니다.');
  const fat = fatSectors.flatMap(id => words(sector(id)));
  function chain(start, list, getSector, unit, length) {
    if (length === 0) return new Uint8Array();
    if (length > limit) throw new Error('HWP 데이터 스트림이 너무 큽니다.');
    const pieces = [], seen = new Set();
    let id = start;
    while (id !== END && id !== FREE && (length === undefined || pieces.length * unit < length)) {
      if (seen.has(id) || id >= list.length || (pieces.length + 1) * unit > limit) throw new Error('HWP 데이터 스트림이 손상되었습니다.');
      seen.add(id); pieces.push(getSector(id)); id = list[id];
    }
    if (length !== undefined && pieces.length * unit < length) throw new Error('HWP 데이터가 일부 누락되었습니다.');
    const output = new Uint8Array(length ?? pieces.length * unit);
    pieces.forEach((part, i) => output.set(part.subarray(0, output.byteLength - i * unit), i * unit));
    return output;
  }
  const directory = chain(u32(48), fat, sector, size);
  const entries = [];
  for (let i = 0; i + 128 <= directory.byteLength; i += 128) {
    const entry = new DataView(directory.buffer, i, 128);
    const nameSize = entry.getUint16(64, true);
    if (nameSize > 64 || nameSize < 2 || nameSize % 2) { entries.push(null); continue; }
    const name = utf16.decode(directory.subarray(i, i + nameSize - 2));
    entries.push({name, type: entry.getUint8(66), left: entry.getUint32(68, true), right: entry.getUint32(72, true), child: entry.getUint32(76, true), start: entry.getUint32(116, true), length: Number(entry.getBigUint64(120, true) & (shift === 9 ? 0xffffffffn : 0xffffffffffffffffn))});
  }
  const base = entries[0];
  if (base?.type !== 5) throw new Error('HWP 문서 디렉터리가 손상되었습니다.');
  function children(rootId) {
    const result = [], pending = [rootId], seen = new Set();
    while (pending.length) {
      const id = pending.pop();
      if (id === FREE) continue;
      if (seen.has(id) || !entries[id]) throw new Error('HWP 문서 디렉터리가 손상되었습니다.');
      seen.add(id);
      const node = entries[id];
      pending.push(node.left, node.right);
      result.push(node);
    }
    return result;
  }
  const top = children(base.child);
  const header = top.find(entry => entry.name === 'FileHeader' && entry.type === 2);
  const body = top.find(entry => entry.name === 'BodyText' && entry.type === 1);
  if (!header || !body) throw new Error('HWP 5.x 본문을 찾을 수 없습니다.');
  const miniFat = words(chain(u32(60), fat, sector, size, u32(64) * size));
  const miniStream = chain(base.start, fat, sector, size, base.length);
  const read = entry => entry.length < u32(56)
    ? chain(entry.start, miniFat, id => {
      const start = id * miniSize;
      if (start + miniSize > miniStream.length) throw new Error('HWP 소형 스트림이 손상되었습니다.');
      return miniStream.subarray(start, start + miniSize);
    }, miniSize, entry.length)
    : chain(entry.start, fat, sector, size, entry.length);
  return {header: read(header), sections: children(body.child).filter(entry => entry.type === 2 && /^Section\d+$/.test(entry.name)).sort((a,b) => Number(a.name.slice(7)) - Number(b.name.slice(7))).map(read)};
}

function paragraph(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let out = '';
  for (let i = 0; i + 1 < bytes.length;) {
    const char = view.getUint16(i, true);
    if (char >= 32) { out += String.fromCharCode(char); i += 2; }
    else if ([1,2,3,4,5,6,7,8,9,11,12,14,15,16,17,18,21,22,23].includes(char)) { if (char === 9) out += ' '; i += 16; }
    else { if ([10,13].includes(char)) out += '\n'; else if ([30,31].includes(char)) out += ' '; i += 2; }
  }
  return out.trim();
}

function hwpSection(bytes) {
  const result = [];
  const controls = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let recordCount = 0;
  for (let i = 0; i + 4 <= bytes.length;) {
    const header = view.getUint32(i, true); i += 4;
    const tag = header & 1023, level = (header >>> 10) & 1023;
    let size = header >>> 20;
    if (size === 4095) { size = view.getUint32(i, true); i += 4; }
    if (i + size > bytes.length || ++recordCount > 200000) throw new Error('HWP 본문 레코드가 손상되었습니다.');
    const current = new DataView(bytes.buffer, bytes.byteOffset + i, size);
    const payload = bytes.subarray(i, i + size); i += size;
    while (controls.length && controls.at(-1).level >= level) controls.pop();
    if (tag === 71 && size >= 4 && utf8.decode(payload.subarray(0,4)) === ' lbt') {
      const table = {cells: []};
      controls.push({level, table, cell: null});
      result.push(table);
    } else if (tag === 72 && controls.length && size >= 14) {
      const top = controls.at(-1);
      if (level !== top.level + 1 || size < 30) continue;
      top.cell = {col:current.getUint16(8,true),row:current.getUint16(10,true),colSpan:current.getUint16(12,true),rowSpan:current.getUint16(14,true),parts:[]};
      top.table.cells.push(top.cell);
    } else if (tag === 67) {
      const value = paragraph(payload);
      if (!value) continue;
      if (controls.at(-1)?.cell?.parts) controls.at(-1).cell.parts.push(value);
      else if (!controls.length) result.push(value);
    }
  }
  return result.filter(item => typeof item === 'string' || item.cells.length).map(item => typeof item === 'string' ? item : {cells:item.cells.map(({parts,...cell})=>({...cell,text:parts.join('\n')}))});
}

async function zipSections(buffer) {
  const bytes = new Uint8Array(buffer), view = new DataView(buffer);
  let end = bytes.length - 22;
  const u16 = i => view.getUint16(i, true), u32 = i => view.getUint32(i, true);
  while (end >= 0 && end >= bytes.length - 65557 && u32(end) !== 0x06054b50) end--;
  if (end < 0 || end < bytes.length - 65557) throw new Error('HWPX 압축 구조를 읽을 수 없습니다.');
  const count = u16(end + 10);
  let cursor = u32(end + 16), total = 0;
  const sections = [];
  for (let n = 0; n < count; n++) {
    if (u32(cursor) !== 0x02014b50) throw new Error('HWPX 압축 목록이 손상되었습니다.');
    const nameLength = u16(cursor+28), filename = utf8.decode(bytes.subarray(cursor+46,cursor+46+nameLength));
    if (/^Contents\/section\d+\.xml$/.test(filename)) {
      const flags = u16(cursor+8), method = u16(cursor+10), compressed = u32(cursor+20), expected = u32(cursor+24), local = u32(cursor+42);
      if ((flags & 1) || ![0,8].includes(method) || (total += expected) > limit || u32(local) !== 0x04034b50) throw new Error('지원하지 않는 HWPX 본문입니다.');
      const start = local+30+u16(local+26)+u16(local+28);
      const data = bytes.subarray(start,start+compressed);
      const xml = method === 8 ? await inflate(data) : data;
      if (xml.byteLength !== expected) throw new Error('HWPX 본문 크기가 올바르지 않습니다.');
      sections.push({index:Number(filename.match(/\d+/)[0]),xml:utf8.decode(xml)});
    }
    cursor += 46 + nameLength + u16(cursor+30) + u16(cursor+32);
  }
  return sections.sort((a,b)=>a.index-b.index);
}

function parseXmlTables(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('지원하지 않는 HWPX XML 구조입니다.');
  const doc = new DOMParser().parseFromString(xml,'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('HWPX 본문을 해석할 수 없습니다.');
  const byName = (element, name) => [...element.children].filter(child=>child.localName === name);
  const out = [];
  const parseTable = node => ({cells:byName(node,'tr').flatMap(tr=>byName(tr,'tc').map(tc=>{
    const pos = byName(tc,'cellAddr')[0], span = byName(tc,'cellSpan')[0];
    const paras = byName(byName(tc,'subList')[0] ?? tc,'p');
    const text = paras.map(p=>[...p.getElementsByTagNameNS('*','t')].filter(t=>!t.closest('tbl') || t.closest('tbl')===node).map(t=>t.textContent).join('')).join('\n').trim();
    return {row:Number(pos?.getAttribute('rowAddr')),col:Number(pos?.getAttribute('colAddr')),rowSpan:Number(span?.getAttribute('rowSpan')??1),colSpan:Number(span?.getAttribute('colSpan')??1),text};
  }))});
  function visit(node) {
    if (node.localName === 'tbl') { out.push(parseTable(node)); return; }
    if (node.localName === 't' && node.textContent.trim()) out.push(node.textContent.trim());
    for (const child of node.children) visit(child);
  }
  visit(doc.documentElement);
  return out;
}

export async function readHangul(file) {
  if (file.size > limit) throw new Error('한글 파일은 12 MB 이하만 읽을 수 있습니다.');
  const buffer = await file.arrayBuffer();
  let items;
  if (/\.hwpx$/i.test(file.name)) {
    const sections = await zipSections(buffer);
    items = sections.flatMap(section=>parseXmlTables(section.xml));
  } else {
    const {header, sections} = cfbStreams(buffer);
    if (!utf8.decode(header.subarray(0,32)).startsWith('HWP Document File') || header.length < 40 || header[35] !== 5) throw new Error('HWP 5.x 파일을 선택해 주세요.');
    const flags = new DataView(header.buffer,header.byteOffset).getUint32(36,true);
    if (flags & (2 | 4 | 16 | 256)) throw new Error('암호, 배포 제한, DRM 또는 인증서 암호화가 있는 HWP는 읽을 수 없습니다.');
    items = [];
    let size = 0;
    for (const section of sections) {
      let plain = section;
      if (flags & 1) {
        try { plain = await inflate(section); }
        catch (error) {
          if (section.length < 9) throw error;
          const length = new DataView(section.buffer,section.byteOffset).getUint32(section.length-4,true);
          if (length > limit) throw error;
          plain = await inflate(section.subarray(0,-8));
          if (plain.length !== length) throw error;
        }
      }
      if ((size += plain.byteLength) > limit) throw new Error('HWP 본문이 너무 큽니다.');
      items.push(...hwpSection(plain));
    }
  }
  if (!items.some(item=>typeof item !== 'string' && item.cells.length)) throw new Error('예약 시간표에 사용할 표를 찾지 못했습니다.');
  return items;
}

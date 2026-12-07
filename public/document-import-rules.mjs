const dayNames = ['월','화','수','목','금','토','일'];
const dateFormat = /^\d{4}-\d{2}-\d{2}$/;
const normalize = value => String(value ?? '').normalize('NFKC').replace(/[\u2010-\u2014−]/g,'-');
const label = value => normalize(value).trim().replace(/\s+/g,' ');
const key = value => label(value).replace(/[ \t·.]/g,'').toLowerCase();
const documentUser = (text, config) => {
  const clean=key(text);
  const found=config.groups.filter(group=>group.active&&group.id!=='__admin__'&&clean.includes(key(group.label))).sort((a,b)=>b.label.length-a.label.length)[0];
  return found?.label || config.group || '관리자';
};
const toISO = (y,m,d) => {
  const digits = [String(y),String(m).padStart(2,'0'),String(d).padStart(2,'0')].join('-');
  if (!dateFormat.test(digits)) return '';
  const date = new Date(digits+'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0,10) === digits ? digits : '';
};
const locationKey = value => {
  const normalized = key(value);
  const suffixFloor = normalized.match(/^(.+?)([1-9]\d*층)$/);
  return suffixFloor ? suffixFloor[2]+suffixFloor[1] : normalized;
};
const roomTerms = value => {
  const raw = label(value).split(/\s+-\s+/)[0];
  const without = raw.replace(/\([^()]*\)/g,'').trim();
  return [...new Set([raw,without,...[...raw.matchAll(/\(([^()]+)\)/g)].map(m=>m[1]).filter(s=>/(실|관|교실|운동장)\s*\d*$/.test(s))].filter(Boolean))];
};

function roomMatcher(config) {
  const rooms = config.rooms.filter(room=>room.active);
  const aliases = new Map();
  for (const line of String(config.aliases ?? '').split(/\r?\n/).map(s=>s.trim()).filter(Boolean)) {
    const [source,target,...extra] = line.split('=').map(s=>s.trim());
    const targets = target === '__skip__' ? [{id:'__skip__',name:'등록하지 않음'}] : rooms.filter(room=>locationKey(room.name) === locationKey(target) || room.id === target);
    if (!source || !target || extra.length || targets.length !== 1) throw new Error('장소 이름 연결을 확인하세요. 한 줄에 문서명 = 등록된 특별실명으로 입력합니다.');
    aliases.set(locationKey(source),{label:source,room:targets[0]});
  }
  const terms = rooms.map(room=>({label:room.name,room}));
  for (const term of aliases.values()) terms.push(term);
  function find(names) {
    const hits = new Map();
    for (const name of names) {
      const wanted = locationKey(name);
      if (aliases.has(wanted)) { const {room}=aliases.get(wanted); hits.set(room.id,room); continue; }
      for (const room of rooms) if (locationKey(room.name) === wanted) hits.set(room.id,room);
    }
    return [...hits.values()];
  }
  function inText(text) {
    const clean = normalize(text);
    const matches = [];
    for (const {label:name, room} of terms) {
      const safe = label(name).replace(/[.*+?^\${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s*');
      for (const match of clean.matchAll(new RegExp('(^|[^\\p{L}\\p{N}])('+safe+')(?=$|[^\\p{L}\\p{N}])','giu'))) {
        const at = match.index + match[1].length;
        if (/^\s*(?:앞|옆|뒤|근처|주변)(?:$|[\s,.)])/.test(clean.slice(at+match[2].length))) continue;
        matches.push({start:at,end:at+match[2].length,room});
      }
    }
    const nonNested = matches.filter(m=>!matches.some(longer=>longer.start<=m.start && longer.end>=m.end && longer.end-longer.start>m.end-m.start));
    return [...new Map(nonNested.map(hit=>[hit.room.id,hit.room])).values()];
  }
  return {find,inText};
}

function clockRanges(source) {
  const ranges = [];
  const numbered = normalize(source);
  for (const m of numbered.matchAll(/(?:(\b[A-Z])\s*반\s*[:：]\s*)?(?<!\d)(\d{1,2})\s*[:.]?\s*(\d{2})\s*(?:~|～|-|∼)\s*(\d{1,2})\s*[:.]?\s*(\d{2})(?!\d)/g)) {
    const [,section,h1,m1,h2,m2] = m;
    if (+h1 > 23 || +h2 > 23 || +m1 > 59 || +m2 > 59) continue;
    const start = h1.padStart(2,'0')+':'+m1, end = h2.padStart(2,'0')+':'+m2;
    if (start >= end) continue;
    ranges.push({start,end,section:section ? section+'반' : ''});
  }
  return ranges;
}

function periodRange(text) {
  const src=normalize(text);
  const m=src.match(/(?<!\d)([1-9])(?:\s*교시)?\s*[~-]\s*([1-9])\s*교시/);
  if (m) return +m[1] <= +m[2] ? {start:m[1]+'교시',end:m[2]+'교시'} : null;
  if (/\d\s*[,·/]\s*\d\s*교시/.test(src)) return null;
  const hits=[...src.matchAll(/(?<!\d)([1-9])\s*교시/g)];
  return hits.length === 1 ? {start:hits[0][1]+'교시',end:hits[0][1]+'교시'} : null;
}
const cellsAt = (cells,row)=>cells.filter(c=>c.row===row).sort((a,b)=>a.col-b.col);
const width = c=>Number(c.colSpan)||1;
const dayCell = c=>dayNames.indexOf(label(c.text).replace(/요일$/,''))+1;
const periodCell = c=>label(c.text).match(/^([1-9])(?:\s*교시)?$/)?.[1];

function weekly(config, room, kind, day, times, group, purpose, range) {
  return {room:room.name,kind,days:String(day),start:times.start,end:times.end,group,purpose:label(purpose).slice(0,100),mode:'weekly',from:range.from,to:range.to,dates:''};
}

export function readFixed(items, config) {
  const matcher=roomMatcher(config), rows=[],issues=[];
  const notes=[];
  const range={from:config.from,to:config.to};
  if (!range.from || !range.to || range.from > range.to) throw new Error('전담 시간표를 적용할 시작일과 종료일을 선택해 주세요.');
  let blocks=0;
  const roomReview = new Set();
  for (const item of items) {
    if (!item.cells) continue;
    const cells=item.cells;
    const rowIndices=[...new Set(cells.map(c=>c.row))].sort((a,b)=>a-b);
    for (const header of rowIndices) {
      const days=cellsAt(cells,header).filter(c=>dayCell(c) > 0);
      if (days.length < 5) continue;
      const segments=[];
      for(const day of days) {
        if (dayCell(day)===1 || !segments.length) segments.push([]);
        segments.at(-1).push(day);
      }
      for (const segment of segments.filter(g=>g.length===5&&g.every((c,i)=>dayCell(c)===i+1))) {
        const first=segment[0].col, edge=segment.at(-1).col+width(segment.at(-1));
        const headingCell=cellsAt(cells,header-1).find(c=>c.col<=first&&c.col+width(c)>=edge&&label(c.text));
        if (!headingCell) continue;
        const heading=headingCell.text.split(/\r?\n/)[0].trim();
        const hits=matcher.find(roomTerms(heading));
        blocks++;
        if(hits.some(room=>room.id==='__skip__')) continue;
        const rangeLabel=heading.replace(/\s+-\s+.*$/,'');
        const isShared=/\//.test(rangeLabel);
        if ((hits.length !== 1 || isShared) && !roomReview.has(heading)) {
          roomReview.add(heading);
          issues.push({place:heading,reason:isShared ? '공용 시간표입니다. 문서의 공용 표 제목 전체를 한 장소에 연결한 경우에만 적용합니다.' : hits.length>1?'여러 특별실 이름과 일치합니다.':'등록된 특별실과 연결해 주세요.'});
        }
        const explicitlyMapped=String(config.aliases??'').split(/\r?\n/).some(line=>locationKey(line.split('=')[0])===locationKey(heading));
        if (hits.length !== 1 || (isShared && !explicitlyMapped)) continue;
        const periods=[];
        for (const index of rowIndices.filter(row=>row>header)) {
          const number=cellsAt(cells,index).find(c=>c.col>=headingCell.col&&c.col+width(c)===first);
          const period=number&&periodCell(number);
          if (!period || (periods.length && +period<=+periods.at(-1))) break;
          periods.push(period);
          for (const day of segment) {
            const subset=cellsAt(cells,index).filter(c=>c.col>=day.col&&c.col<day.col+width(day)&&label(c.text));
            const raw=subset.map(c=>label(c.text));
            if (!raw.length) continue;
            const place=heading+' · '+dayNames[dayCell(day)-1]+' '+period+'교시';
            const classes=[...new Set(raw.flatMap(text=>[...text.matchAll(/(?<!\d)([1-6])\s*-\s*(\d{1,2})(?!\d)/g)].map(m=>m[1]+'-'+m[2])))];
            const special=raw.filter(text=>/\/|\(\s*[1-6]\s*\)|[12]\s*학기/.test(text));
            if (special.length || !classes.length) {
              issues.push({place,reason:'공동 수업·공용 시간·학기 조건을 확인해 주세요.',detail:raw.join(' · ')});
              // An assigned class in an adjacent split cell still occupies the room.
              if (raw.some(text=>/\/|[12]\s*학기/.test(text)) || !classes.length) continue;
            }
            const classNames=classes.map(value=>value.replace(/(\d+)-(\d+)/,'$1학년 $2반'));
            const found=classes.length===1?config.groups.find(group=>group.active&&[classes[0],classNames[0]].some(value=>key(value)===key(group.label))):null;
            const subject=/과학실/.test(heading)?'과학 전담':/영어실/.test(heading)?'영어 전담':/체육관|운동장/.test(heading)?'체육 전담':/컴퓨터실/.test(heading)?'컴퓨터실 수업':raw.some(t=>t.includes('전담'))?'전담 수업':'특별실 수업';
            rows.push(weekly(config,hits[0],'fixed',dayCell(day),{start:period+'교시',end:period+'교시'},found?.label??config.group,subject+' · '+classNames.join(', '),range));
          }
        }
      }
    }
  }
  if (!blocks) throw new Error('교과전담 시간표의 특별실 제목과 월~금 교시 표를 찾지 못했습니다.');
  notes.push('교시별 시각은 서비스의 교시 시간표를 적용합니다.');
  return {rows,issues,notes};
}

function noteDates(text) {
  const out={};
  const src=normalize(text);
  const full='(20\\d{2})\\s*[.\\/-]\\s*(\\d{1,2})\\s*[.\\/-]\\s*(\\d{1,2})';
  const after=src.match(new RegExp('방과후\\s*시작일\\s*[:：]?\\s*'+full+'\\s*\\.?\\s*(?:\\([월화수목금토일]\\))?\\s*[~～∼-]\\s*'+full));
  if (after) { out.from=toISO(after[1],after[2],after[3]);out.to=toISO(after[4],after[5],after[6]); }
  for (const m of src.matchAll(new RegExp('([12])\\s*학년\\s*-\\s*'+full,'g'))) out[m[1]]=toISO(m[2],m[3],m[4]);
  return out;
}

export function readAfter(items, config) {
  const matcher=roomMatcher(config), rows=[],issues=[],notes=[];
  let matchedTable=false;
  for(const item of items) {
    if(!item.cells) continue;
    const cells=item.cells;
    const header=[...new Set(cells.map(c=>c.row))].map(row=>cellsAt(cells,row)).find(cells=>cells.filter(c=>dayCell(c)>0).length===5);
    if(!header) continue;
    matchedTable=true;
    const days=header.filter(c=>dayCell(c)>0);
    const dates=noteDates(cells.map(c=>c.text).join('\n'));
    const to=config.to||dates.to;
    for(const day of days) {
      const inColumn=cells.filter(c=>c.col===day.col&&c.row>day.row).sort((a,b)=>a.row-b.row);
      for(const cell of inColumn) {
        if(width(cell)!==1||!cell.text.trim()||clockRanges(cell.text).length) continue;
        const lastPlace=[...cell.text.matchAll(/\(([^()]+)\)/g)].at(-1);
        if(!lastPlace||/^[월화수목금토일]$/.test(lastPlace[1])) continue;
        const place=label(lastPlace[1]);
        const purpose=label(cell.text.slice(0,lastPlace.index));
        const timeCell=inColumn.find(c=>c.row===cell.row+(cell.rowSpan||1));
        const times=clockRanges(timeCell?.text??'');
        const groupCell=cells.find(c=>c.col===1&&c.row<=cell.row&&c.row+(c.rowSpan||1)>cell.row&&/^초\s*[12]$/.test(label(c.text)));
        const grade=groupCell?label(groupCell.text).at(-1):'';
        const from=config.from||(grade?(dates[grade]||dates.from):dates.from);
        const title=dayNames[dayCell(day)-1]+'요일 · '+purpose;
        const hits=matcher.find([place]);
        if(hits.some(room=>room.id==='__skip__')) continue;
        if(hits.length!==1||!times.length||!from||!to||from>to) {
          issues.push({place:title,reason:hits.length!==1?'특별실을 연결해 주세요.':!times.length?'수업 시작·종료 시각을 읽지 못했습니다.':'운영 기간을 확인해 주세요.',detail:place});
          continue;
        }
        for(const time of times) rows.push(weekly(config,hits[0],'after',dayCell(day),time,documentUser(cell.text,config),purpose+(time.section?' '+time.section:''),{from,to}));
      }
    }
    if(dates.from&&dates.to) notes.push('문서의 방과후 운영 기간 '+dates.from+' ~ '+dates.to+'를 읽었습니다. 상단에서 날짜를 직접 입력하면 입력한 날짜를 적용합니다.');
  }
  if(!matchedTable) throw new Error('방과후 수업명·장소와 시각이 들어 있는 월~금 시간표를 찾지 못했습니다.');
  notes.push('보강주와 단축수업 시각 변경은 확정된 별도 일정이 필요합니다.');
  return {rows,issues,notes};
}

export function readEvents(entries,config) {
  const matcher=roomMatcher(config),rows=[],issues=[];
  const notes=['시간 칸이 종일 또는 비어 있을 때는 행사 내용의 시각이나 교시를 사용합니다.'];
  for(const entry of entries) {
    const desc=label(entry.description);
    if(!desc)continue;
    const hits=matcher.inText(desc+' '+label(entry.location));
    if(hits.some(room=>room.id==='__skip__')) continue;
    if(!hits.length)continue;
    const place=(entry.date||'날짜 불명')+' · PDF '+entry.page+'쪽';
    const inBody=clockRanges(desc), inColumn=clockRanges(entry.time), byPeriod=periodRange(desc);
    const time=inColumn[0]??inBody[0]??byPeriod;
    const conflict=inColumn.length && inBody.length && (inColumn[0].start!==inBody[0].start||inColumn[0].end!==inBody[0].end);
    if(hits.length!==1||/\s등(?:$|[\s,.])/.test(desc)||!entry.date||!time||inBody.length>1||conflict||entry.confidence<67) {
      const reason=hits.length!==1||/\s등(?:$|[\s,.])/.test(desc)?'여러 장소 또는 확정되지 않은 장소가 표시됩니다.':!entry.date?'날짜를 읽지 못했습니다.':!time?'시작 및 종료 시각이나 교시가 필요합니다.':conflict||inBody.length>1?'표의 시각과 본문 시각을 확인해 주세요.':'이미지 인식 결과를 확인해 주세요.';
      issues.push({place,reason,detail:desc,room:hits.map(room=>room.name).join(', ')});
      continue;
    }
    rows.push({room:hits[0].name,kind:'event',days:'',start:time.start,end:time.end,group:documentUser(desc,config),purpose:desc.slice(0,100),mode:'dates',from:entry.date,to:entry.date,dates:entry.date});
  }
  return {rows,issues,notes};
}

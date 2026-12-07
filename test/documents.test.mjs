import test from 'node:test';
import assert from 'node:assert/strict';
import {readFixed,readAfter,readEvents} from '../public/document-import-rules.mjs';
import {extractCalendarPage} from '../public/school-calendar-pdf.mjs';

const cell = (row,col,text,colSpan=1,rowSpan=1)=>({row,col,text,colSpan,rowSpan});
const rooms = ['과학실 2','체육관','컴퓨터실','도서실','다목적실','활동실','맞춤형교실1'].map(name=>({id:name,name,active:true}));
const config = {rooms,groups:[{id:'g',label:'6학년 4반',active:true}],group:'학교 수업',from:'2026-03-02',to:'2026-07-20'};

test('연결에서 등록하지 않음을 선택한 장소는 후보와 확인 목록에서 제외한다',()=>{
  const slots=['월','화','수','목','금'].map((day,i)=>cell(1,i+1,day));
  const items=[{cells:[cell(0,0,'미등록실',6),...slots,cell(2,0,'1'),cell(2,1,'6-4')]}];
  const unresolved=readFixed(items,config);
  assert.equal(unresolved.issues.length,1);
  const skipped=readFixed(items,{...config,aliases:'미등록실 = __skip__'});
  assert.equal(skipped.rows.length,0);
  assert.equal(skipped.issues.length,0);
  const matched=readFixed(items,{...config,aliases:'미등록실 = 체육관'});
  assert.equal(matched.rows[0].room,'체육관');
  assert.equal(matched.rows[0].group,'6학년 4반');
});

test('교과전담은 병합된 요일 칸과 동시에 사용하는 두 학급을 하나의 예약으로 읽는다',()=>{
  const slots=['월','화','수','목','금'].map((day,i)=>cell(1,i*2+1,day,2));
  const {rows,issues}=readFixed([{cells:[cell(0,0,'체육관(두 반 동시)',11),...slots,cell(2,0,'1'),cell(2,1,'6-4'),cell(2,2,'4-2'),cell(2,3,'6-4',2),cell(2,7,'5-4/6-4',2)]}],config);
  assert.equal(rows.length,2);
  assert.equal(rows[0].room,'체육관');
  assert.match(rows[0].purpose,/6학년 4반, 4학년 2반/);
  assert.equal(rows[1].group,'6학년 4반');
  assert.equal(rows[1].days,'2');
  assert.equal(issues.length,1);
});

test('방과후 실제 A·B반 간격을 유지하며 보강주를 정규 기간에 붙이지 않는다',()=>{
  const days=['월','화','수','목','금'].map((day,i)=>cell(0,i+2,day));
  const data=[...days,cell(1,2,'창의과학\n(2층 과학실)'),cell(2,2,'A반: 13:50~15:10\nB반: 15:20~16:40'),cell(3,0,'비고',2),cell(3,2,'방과후 시작일: 2026.3.9.(월) ~ 2026.7.6.(월) / 보강주: 2026.7.7. ~ 7.13.',5)];
  const result=readAfter([{cells:data}],{...config,from:'',to:'',aliases:'2층 과학실 = 과학실 2'});
  assert.deepEqual(result.rows.map(r=>[r.start,r.end,r.from,r.to]),[['13:50','15:10','2026-03-09','2026-07-06'],['15:20','16:40','2026-03-09','2026-07-06']]);
  assert.equal(result.issues.length,0);
});

test('학교 일정은 교시와 실제 시각을 해석하고 시간 및 장소가 모호한 행을 보류한다',()=>{
  const make=(description,time='종일')=>({description,time,date:'2026-12-03',page:2,confidence:92});
  const result=readEvents([make('특별 수업 (2-4교시, 다목적실)'),make('교내 연수 (1440~1640, 컴퓨터실)'),''].filter(Boolean).concat([make('공동 활동 (도서실, 체육관)','14:00~15:00'),make('수료식 (10:00, 체육관)','10:00~10:00'),make('수업 (15:00~17:00, 도서실)','15:00~16:40'),make('개인 출장')]),config);
  assert.deepEqual(result.rows.map(r=>[r.room,r.start,r.end,r.dates]),[['다목적실','2교시','4교시','2026-12-03'],['컴퓨터실','14:40','16:40','2026-12-03']]);
  assert.equal(result.issues.length,3);
});

test('학교 일정 PDF의 쪽이 바뀌어도 병합된 날짜를 이어서 읽는다',()=>{
  const width=1000,height=760;
  const base=()=>new Uint8ClampedArray(width*height*4).fill(255);
  const line=(data,y,start)=>{for(let i=start;i<950;i++){const n=(y*width+i)*4;data[n]=data[n+1]=data[n+2]=229;}};
  const word=(text,x,y)=>({text,bbox:{x0:x,y0:y,x1:x+32,y1:y+13}});
  const first=base();
  [90,140,190].forEach(y=>line(first,y,55));
  const state={month:'',day:''};
  const a=extractCalendarPage([word('2026-12',55,48),word('02',62,100),word('행사 A',235,100),word('03',62,150),word('행사 B',235,150)],{data:first,width,height},state,1);
  assert.deepEqual(a.entries.map(e=>e.date),['2026-12-02','2026-12-03']);
  const second=base();
  [35,85].forEach(y=>line(second,y,121));
  const b=extractCalendarPage([word('행사 C',235,49)],{data:second,width,height},state,2);
  assert.equal(b.entries[0].date,'2026-12-03');
});

test('문서에서 확인된 등록 사용자를 우선하고 없으면 관리자로 지정한다',()=>{
  const make=description=>({description,time:'09:00~09:40',date:'2026-12-08',page:1,confidence:95});
  const result=readEvents([make('6학년 4반 수업 (다목적실)'),make('전체 행사 (체육관)')],{...config,group:'관리자'});
  assert.deepEqual(result.rows.map(row=>row.group),['6학년 4반','관리자']);
});

test('방과후 문서의 제외할 장소는 다시 파일을 읽지 않고 연결 결과에 반영된다',()=>{
  const days=['월','화','수','목','금'].map((day,i)=>cell(0,i+2,day));
  const items=[{cells:[...days,cell(1,2,'과학 (2층 과학실)'),cell(2,2,'14:00~15:00')]}];
  const pending=readAfter(items,config);
  assert.equal(pending.issues[0].detail,'2층 과학실');
  const result=readAfter(items,{...config,aliases:'2층 과학실 = __skip__'});
  assert.equal(result.rows.length,0);
  assert.equal(result.issues.length,0);
});

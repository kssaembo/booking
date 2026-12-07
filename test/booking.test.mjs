import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {addDays, dateISO, emptyState, stringifyCsv, parseCsv} from '../shared/model.mjs';
import {processAction} from '../shared/engine.mjs';
import {createGateway, hash, keyed, same} from '../server/transport.mjs';
import {demoConfig, demoTransport} from '../scripts/demo.mjs';

const now = Date.parse('2027-03-01T08:10:00+09:00');
const date = dateISO(now);
const auth = {admin: 'admin-session', adminTag: 'test-tag'};
function fixture() {
  const state = emptyState('test-school');
  state.Sessions.push({id: auth.admin, role: 'admin', expires: now + 86400000, tag: auth.adminTag});
  state.Rooms = [{id: 'r', name: '다목적실', icon: 'layers', active: true, days: [0, 1, 2, 3, 4, 5, 6], start: 510, end: 1060, maxMinutes: 0, order: 0}];
  state.Groups = [{id: 'g', label: '6학년 1반', active: true}];
  const run = (action, input = {}, session = auth) => processAction(state, {action, input, auth: session}, {now, id: randomUUID, pin: () => '189075', hash, keyed: text => keyed(text, 'test-pepper'), same, accessReady: {school: true}});
  return {state, run};
}
const row = {room: 'r', kind: 'fixed', days: '월', start: '1교시', end: '1교시', group: 'g', purpose: '과학 수업', mode: 'weekly'};
const booking = {asAdmin: true, roomId: 'r', groupId: 'g', kind: 'after', date, start: '14:40', end: '15:40', purpose: '방과후 수업'};

test('등록 사용자에 관리자가 없어도 관리자 일괄 예약의 검증과 최종 반영이 가능하다',()=>{
  const {run,state}=fixture();
  const rows=[{...row,group:'관리자'}], options={from:date,to:date};
  const preview=run('importPreview',{rows,options});
  assert.equal(preview.errors.length,0);
  assert.equal(preview.generated,1);
  run('importCommit',{rows,options,stamp:preview.stamp,operation:randomUUID(),strategy:'strict'});
  assert.equal(state.Reservations[0].groupId,'__admin__');
  assert.equal(run('adminData',{from:date,to:date}).reservations[0].groupLabel,'관리자');
});

test('시간 경계가 이어지는 예약은 허용하고 실제 시간이 겹치면 거절한다', () => {
  const {run} = fixture();
  run('save', booking);
  run('save', {...booking, start: '15:40', end: '16:40'});
  assert.throws(() => run('save', {...booking, start: '14:25', end: '14:41'}), {code: 'CONFLICT'});
  assert.equal(run('view', {from: date}).reservations.length, 2);
});

test('연간 4천여 건을 검증·저장하고 같은 요청과 같은 입력을 다시 처리해도 한 번만 저장한다', () => {
  const {run, state} = fixture();
  const rows = [];
  for (let i = 0; i < 80; i++) {
    state.Rooms.push({...state.Rooms[0], id: `s-${i}`, name: `특별실 ${i}`});
    rows.push({...row, room: `s-${i}`});
  }
  const options = {from: date, to: addDays(date, 364)};
  const preview = run('importPreview', {rows, options});
  assert.equal(preview.generated, 4240);
  assert.equal(state.Reservations.length, 0);
  const operation = randomUUID();
  const first = run('importCommit', {rows, options, stamp: preview.stamp, operation, strategy: 'strict'});
  assert.equal(first.saved, 4240);
  assert.equal(run('importCommit', {rows, options, stamp: preview.stamp, operation}).batchId, first.batchId);
  assert.equal(run('importCommit', {rows, options, stamp: preview.stamp, operation: randomUUID()}).batchId, first.batchId);
  assert.equal(state.Reservations.length, 4240);
});

test('방학·공휴일 제외는 예약 종류별로 적용하며 격주 기준을 유지한다', () => {
  const {run, state} = fixture();
  state.SchoolCalendar.push({id: 'summer', type: 'vacation', start: addDays(date, 7), end: addDays(date, 13), label: '방학'});
  state.SchoolCalendar.push({id: 'public', type: 'holiday', start: addDays(date, 14), end: addDays(date, 14), label: '공휴일'});
  const options = {from: date, to: addDays(date, 28), exclusions: {fixed: ['vacation', 'holiday'], after: ['holiday']}};
  const preview = run('importPreview', {rows: [row, {...row, mode: 'daily', kind: 'after', start: '방과후 1부', end: '방과후 1부'}, {...row, mode: 'fortnight', start: '2교시', end: '2교시'}], options});
  assert.equal(preview.generated, 33);
  assert.equal(preview.excluded, 4);
  assert.equal(preview.dates.filter(item => item.kind === 'after' && item.date === addDays(date, 7)).length, 1);
});

test('일괄 수정 뒤 취소·변경한 회차가 복원되지 않는다', () => {
  const {run, state} = fixture();
  const options = {from: date, to: addDays(date, 22)};
  const rows = [row];
  const first = run('importCommit', {rows, options, stamp: run('importPreview', {rows, options}).stamp, operation: randomUUID()});
  const [a, b] = state.Reservations;
  run('cancel', {id: a.id, asAdmin: true});
  run('save', {...b, asAdmin: true, start: 590, end: 630, purpose: '개별 변경'});
  const changed = [{...row, purpose: '일괄 변경', start: '3교시', end: '3교시'}];
  const draft = {rows: changed, options, batchId: first.batchId};
  run('importCommit', {...draft, stamp: run('importPreview', draft).stamp, operation: randomUUID()});
  assert.equal(state.Reservations.find(item => item.id === a.id).status, 'canceled');
  assert.equal(state.Reservations.find(item => item.id === b.id).purpose, '개별 변경');
  assert.equal(state.Reservations.filter(item => item.status === 'active' && item.purpose === '일괄 변경').length, 2);
});

test('미리보기 뒤 다른 예약이 저장되면 일괄 작업을 다시 검증한다', () => {
  const {run, state} = fixture();
  const draft = {rows: [row], options: {from: date, to: addDays(date, 15)}};
  const preview = run('importPreview', draft);
  run('save', {...booking, start: '09:00', end: '09:40'});
  assert.throws(() => run('importCommit', {...draft, stamp: preview.stamp, operation: randomUUID()}), {code: 'STALE'});
  assert.equal(state.ImportBatches.length, 0);
  const revised = run('importPreview', draft);
  const commit = run('importCommit', {...draft, stamp: revised.stamp, operation: randomUUID(), strategy: 'skip'});
  assert.equal(commit.saved, 2);
});

test('접속 코드 재발급은 사용자 ID와 이전 예약을 유지하고 이전 세션을 만료시킨다', () => {
  const {run, state} = fixture();
  state.Users.push({id: 'owner', groupId: 'g', active: true, codeHash: keyed('pin:123456', 'test-pepper')});
  state.Sessions.push({id: 'prior', role: 'user', userId: 'owner', expires: now + 50000});
  const owner = {user: 'prior'};
  const created = run('save', {...booking, asAdmin: false}, owner);
  const {issued} = run('userAction', {id: 'owner', operation: 'reissue'});
  assert.equal(issued[0].id, 'owner');
  assert.throws(() => run('mine', {}, owner), {code: 'CODE_REQUIRED'});
  const session = 'b'.repeat(64), client = 'a'.repeat(64);
  assert.equal(run('userLogin', {code: '123456'}, {newSession: session, client}).error, 'AUTH_FAILED');
  assert.equal(run('userLogin', {code: issued[0].code}, {newSession: session, client}).signedIn, true);
  assert.equal(run('mine', {}, {user: session})[0].id, created.id);
});

test('같은 학급의 개별 코드를 분리하고 API 동시 예약에서는 한 요청만 저장한다', async () => {
  const gateway = createGateway(demoConfig, await demoTransport(null, () => now), {demo: true, secure: false});
  const origin = 'http://local.test';
  async function call(action, input = {}, cookie = '', site = origin) {
    const response = await gateway(new Request(`${origin}/api/rpc`, {method: 'POST', headers: {origin: site, cookie, 'content-type': 'application/json'}, body: JSON.stringify({action, input})}));
    return {response, result: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] ?? ''};
  }
  const a = await call('userLogin', {code: '123456'});
  const b = await call('userLogin', {code: '654321'});
  assert.ok(a.cookie && b.cookie);
  const candidate = {roomId: 'r1', date: addDays(date, 1), start: 940, end: 980, purpose: '동시 예약 검수', requestId: randomUUID()};
  const attempts = await Promise.all([call('save', candidate, a.cookie), call('save', {...candidate, requestId: randomUUID()}, b.cookie)]);
  assert.deepEqual(attempts.map(item => item.response.status).sort(), [200, 409]);
  const first = attempts.findIndex(item => item.result.ok);
  const object = attempts[first].result.data;
  const owner = first === 0 ? a.cookie : b.cookie;
  const other = first === 0 ? b.cookie : a.cookie;
  assert.equal((await call('cancel', {id: object.id}, other)).response.status, 403);
  assert.equal((await call('cancel', {id: object.id, asAdmin: true}, other)).response.status, 403);
  assert.equal((await call('cancel', {id: object.id}, owner, 'https://elsewhere.test')).response.status, 403);
  assert.equal((await call('adminData', {}, owner)).response.status, 403);
  assert.equal((await call('cancel', {id: object.id}, owner)).response.status, 200);
});

test('공통 학교 접근은 현황을 숨기고 개인 코드는 학교 세션과 별도이다', () => {
  const {run, state} = fixture();
  state.Settings[0].access = 'school';
  assert.equal(run('view', {}, {}).canSee, false);
  const auth = {newSession: 'c'.repeat(64), client: '1'.repeat(64), proof: 'school', gateTag: 'school-tag'};
  assert.equal(run('gateLogin', {}, auth).signedIn, true);
  assert.equal(run('view', {}, {gate: auth.newSession, gateTag: auth.gateTag}).canSee, true);
  assert.equal(run('view', {}, {gate: auth.newSession, gateTag: 'rotated'}).canSee, false);
  assert.throws(() => run('save', {...booking, asAdmin: false}, {gate: auth.newSession, gateTag: auth.gateTag}), {code: 'CODE_REQUIRED'});
});

test('CSV는 따옴표와 줄바꿈을 보존하고 수식 셀을 텍스트로 내보낸다', () => {
  const rows = [['과학실', '따옴표 "내용", 2줄\n수업'], ['  =1+1', '일반']];
  assert.deepEqual(parseCsv(stringifyCsv(rows)), [rows[0], ["'  =1+1", '일반']]);
});

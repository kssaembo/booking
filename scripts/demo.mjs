import {randomBytes, randomInt, randomUUID} from 'node:crypto';
import {readFile, writeFile, rename} from 'node:fs/promises';
import {addDays, dateISO, emptyState, weekday} from '../shared/model.mjs';
import {isWriteAction, processAction, AppError} from '../shared/engine.mjs';
import {hash, keyed, same} from '../server/transport.mjs';

const pepper = 'local-demo-only-pin-pepper';
export const demoConfig = {DEMO_ADMIN: 'demo-admin-2027', DEMO_GATE: 'demo-school-2027', RPC_SECRET: 'local-demo-only-transport-key'};

function sample() {
  const date = dateISO(), state = emptyState('local-demo');
  state.Settings[0].year = date.slice(0, 4);
  const year = Number(date.slice(0, 4));
  state.Settings[0].terms = [
    {id: 'year', kind: 'year', label: `${year}학년도`, start: `${year}-03-01`, end: `${year + 1}-02-28`},
    {id: 'term1', kind: 'term', label: '1학기', start: `${year}-03-01`, end: `${year}-07-31`},
    {id: 'term2', kind: 'term', label: '2학기', start: `${year}-08-01`, end: `${year + 1}-02-28`}
  ];
  state.Settings[0].policy.weekends = true;
  state.Rooms = [['체육관', 'ball'], ['다목적실', 'layers'], ['미래형 과학실', 'spark'], ['과학실', 'flask'], ['예절실', 'leaf']].map(([name, icon], order) => ({id: `r${order + 1}`, name, icon, order, active: true, days: [0, 1, 2, 3, 4, 5, 6], start: 510, end: 1060, description: '', maxMinutes: 0}));
  state.Groups = ['6학년 1반', '4학년 2반', '5학년 1반', '3학년 2반', '체육전담', '과학전담', '방과후 담당자', '업무 담당자', '2학년 1반'].map((label, index) => ({id: `g${index + 1}`, label, active: true}));
  state.Users = ['123456', '654321'].map((pin, index) => ({id: `demo-user-${index + 1}`, groupId: 'g1', active: true, codeHash: keyed('pin:' + pin, pepper), created: new Date().toISOString()}));
  const sample = [
    ['r1', 'g5', 540, 580, 'fixed', '체육 전담 수업'], ['r2', 'g8', 590, 630, 'event', '학생자치 회의'], ['r3', 'g3', 540, 630, 'regular', '미래형 과학 수업'], ['r4', 'g6', 590, 630, 'fixed', '과학 전담 수업'], ['r5', 'g9', 540, 580, 'regular', '전통 예절 체험'],
    ['r1', 'g2', 640, 730, 'regular', '체육 활동'], ['r2', 'g4', 690, 730, 'regular', '학년 협력 활동'], ['r3', 'g1', 690, 730, 'regular', '디지털 탐구'], ['r4', 'g6', 640, 680, 'fixed', '과학 전담 수업'], ['r5', 'g8', 690, 730, 'event', '인성교육'],
    ['r1', 'g5', 780, 820, 'fixed', '체육 전담 수업'], ['r3', 'g3', 830, 870, 'regular', '융합과학 프로젝트'], ['r4', 'g6', 780, 820, 'fixed', '과학 전담 수업'], ['r5', 'g4', 830, 870, 'regular', '다도 체험'],
    ['r1', 'g7', 880, 940, 'after', '방과후 배드민턴'], ['r2', 'g7', 940, 1000, 'after', '방과후 방송댄스'], ['r3', 'g7', 880, 940, 'after', '코딩 교실']
  ];
  for (let offset = -15; offset <= 21; offset++) {
    const day = addDays(date, offset);
    if (offset && [0, 6].includes(weekday(day))) continue;
    sample.forEach(([roomId, groupId, start, end, kind, purpose], index) => {
      if (offset && (index + offset) % 3 === 0) return;
      state.Reservations.push({id: randomUUID(), roomId, groupId, start, end, kind, purpose, date: day, status: 'active', ownerId: index === 7 ? 'demo-user-1' : '', created: new Date().toISOString(), updated: new Date().toISOString()});
    });
  }
  return state;
}

export async function demoTransport(path, now = () => Date.now()) {
  let data = path ? await readFile(path, 'utf8').then(JSON.parse).catch(error => { if (error.code === 'ENOENT') return sample(); throw error; }) : sample();
  let queue = Promise.resolve();
  async function execute(request) {
    const write = isWriteAction(request.action);
    const draft = write ? structuredClone(data) : data;
    try {
      const result = processAction(draft, request, {demo: true, now: now(), id: randomUUID, pin: length => Array.from({length}, () => randomInt(10)).join(''), keyed: text => keyed(text, pepper), hash, same});
      if (write) {
        if (path) {
          await writeFile(path + '.tmp', JSON.stringify(draft));
          await rename(path + '.tmp', path);
        }
        data = draft;
      }
      return result.error ? {ok: false, code: result.error, message: result.message} : {ok: true, data: result};
    } catch (error) {
      if (!(error instanceof AppError)) console.error(error);
      return {ok: false, code: error.code ?? 'SERVER', message: error instanceof AppError ? error.message : '데모 데이터를 처리하지 못했습니다.'};
    }
  }
  return request => {
    if (!isWriteAction(request.action)) return execute(request);
    const result = queue.then(() => execute(request));
    queue = result.catch(() => {});
    return result;
  };
}

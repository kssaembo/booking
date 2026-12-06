import {createHash, createHmac, createPublicKey, randomBytes, scrypt, timingSafeEqual, verify} from 'node:crypto';
import {promisify} from 'node:util';
import {AppError} from '../shared/engine.mjs';

export const hash = text => createHash('sha256').update(text).digest('hex');
export const keyed = (text, key) => createHmac('sha256', key).update(text).digest('hex');
export function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
const scryptAsync = promisify(scrypt);
const scryptOptions = {N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024};
export async function passwordHash(password, salt = randomBytes(24).toString('hex')) {
  return `scrypt:${salt}:${(await scryptAsync(password, salt, 64, scryptOptions)).toString('hex')}`;
}
export async function checkPassword(password, expected) {
  if (typeof password !== 'string' || !password || password.length > 256 || !/^scrypt:[a-f0-9]{48}:[a-f0-9]{128}$/.test(expected ?? '')) return false;
  return same(await passwordHash(password, expected.split(':')[1]), expected);
}

let googleKeys;
async function googleDomain(idToken, config, nonce) {
  const [head, body, signature, extra] = String(idToken ?? '').split('.');
  if (!head || !body || !signature || extra) return false;
  const {alg, kid} = JSON.parse(Buffer.from(head, 'base64url'));
  if (alg !== 'RS256' || typeof kid !== 'string') return false;
  const claims = JSON.parse(Buffer.from(body, 'base64url'));
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) || claims.aud !== config.GOOGLE_CLIENT_ID || !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000 || claims.nonce !== nonce || String(claims.hd).toLowerCase() !== config.GOOGLE_HOSTED_DOMAIN.toLowerCase()) return false;
  if (!googleKeys || googleKeys.until <= Date.now() || !googleKeys.keys.some(key => key.kid === kid)) {
    const result = await fetch('https://www.googleapis.com/oauth2/v3/certs', {signal: AbortSignal.timeout(8000)});
    if (!result.ok) return false;
    const maxAge = Number(result.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1] ?? 300);
    googleKeys = {keys: (await result.json()).keys, until: Date.now() + maxAge * 1000};
  }
  const key = googleKeys.keys.find(item => item.kid === kid && item.kty === 'RSA');
  return Boolean(key && verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey({key, format: 'jwk'}), Buffer.from(signature, 'base64url')));
}

const statuses = {INVALID: 400, AUTH_FAILED: 401, CODE_REQUIRED: 401, ACCESS_REQUIRED: 401, FORBIDDEN: 403, RESTRICTED: 403, NOT_FOUND: 404, CONFLICT: 409, STALE: 409, THROTTLED: 429, BUSY: 503, SERVER: 502};
const cookieName = (role, secure) => (secure ? '__Host-' : '') + 'room_' + role;
function cookies(request) {
  return Object.fromEntries((request.headers.get('cookie') ?? '').split(';').map(part => part.trim().split('=')).filter(parts => parts.length === 2));
}
function cookie(role, token, ttl, secure) {
  return `${cookieName(role, secure)}=${token}; Path=/; Max-Age=${ttl}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}
function response(data, headers = {}) {
  return Response.json(data, {status: data.ok ? 200 : statuses[data.code] ?? 500, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers}});
}
function failure(error) {
  return response({ok: false, code: error instanceof AppError ? error.code : 'SERVER', message: error instanceof AppError ? error.message : '예약 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.'});
}

export async function callGas(request, config) {
  const deployment = /^https:\/\/script\.google\.com\/(?:a\/macros\/[A-Za-z0-9.-]+|macros)\/s\/([A-Za-z0-9_-]+)\/exec$/.exec((config.GAS_URL ?? '').trim());
  if (!deployment || (config.RPC_SECRET ?? '').length < 32) throw new AppError('SERVER', '운영 환경의 GAS_URL과 RPC_SECRET을 설정해 주세요.');
  const url = `https://script.google.com/macros/s/${deployment[1]}/exec`;
  const body = JSON.stringify(request), time = Date.now(), nonce = randomBytes(16).toString('hex');
  const envelope = JSON.stringify({time, nonce, body, sig: keyed(`${time}\n${nonce}\n${body}`, config.RPC_SECRET)});
  let remote = await fetch(url, {method: 'POST', body: envelope, headers: {'Content-Type': 'application/json'}, redirect: 'manual', signal: AbortSignal.timeout(47000)});
  if ([301, 302, 303].includes(remote.status)) {
    const redirect = new URL(remote.headers.get('location') ?? '');
    if (redirect.protocol !== 'https:' || redirect.hostname !== 'script.googleusercontent.com') throw new AppError('SERVER', 'GAS 웹 앱의 실행 계정과 접근 권한을 확인해 주세요.');
    remote = await fetch(redirect, {redirect: 'error', signal: AbortSignal.timeout(16000)});
  }
  if (!remote.ok || !remote.headers.get('content-type')?.includes('application/json')) throw new AppError('SERVER', 'GAS 웹 앱 응답을 확인할 수 없습니다. 배포 URL과 권한을 확인해 주세요.');
  return remote.json();
}

export function createGateway(config, transport, {secure = true, demo = false} = {}) {
  const accessReady = {school: demo || Boolean(config.SCHOOL_CODE_HASH), workspace: Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET && config.GOOGLE_HOSTED_DOMAIN && config.APP_ORIGIN)};
  const adminTag = config.ADMIN_PASSWORD_HASH ? hash(config.ADMIN_PASSWORD_HASH) : demo ? 'demo' : '';
  const gateTag = hash([config.SCHOOL_CODE_HASH, config.GOOGLE_CLIENT_ID, config.GOOGLE_HOSTED_DOMAIN].join('|'));
  const loginRoles = {adminLogin: 'admin', userLogin: 'user', gateLogin: 'gate'};
  const allowed = new Set(['view', 'mine', 'availability', 'save', 'cancel', 'adminData', 'adminExport', 'roomImpact', 'adminLogin', 'userLogin', 'gateLogin', 'logout', 'importPreview', 'importCommit', 'cancelBatch', 'bulkCancel', 'roomSave', 'roomOrder', 'roomRemove', 'periodsSave', 'groupSave', 'createClasses', 'issueCodes', 'userAction', 'calendarSave', 'calendarRemove', 'settingsSave', 'backup', 'restore', 'reset', 'newYear', 'revokeAdmins']);
  function baseAuth(request) {
    const values = cookies(request);
    const ip = request.headers.get('x-forwarded-for') ?? 'local';
    const sessions = Object.fromEntries(['admin', 'user', 'gate'].map(role => [role, /^[a-f0-9]{64}$/.test(values[cookieName(role, secure)] ?? '') ? hash(values[cookieName(role, secure)]) : '']));
    return {...sessions, adminTag, gateTag, accessReady, client: keyed(ip, config.RPC_SECRET || 'local-demo')};
  }
  async function login(request, action, input, proof) {
    const raw = randomBytes(32).toString('hex');
    const auth = {...baseAuth(request), newSession: hash(raw), proof};
    const result = await transport({action, input, auth}, config);
    return {result, session: result.ok ? cookie(loginRoles[action], raw, result.data.ttl, secure) : null};
  }
  return async request => {
    try {
      const url = new URL(request.url);
      if (request.method === 'GET' && url.searchParams.has('oauth')) {
        if (!accessReady.workspace) return new Response('Workspace 연동을 설정해 주세요.', {status: 503});
        const oauth = url.searchParams.get('oauth');
        const redirect = `${config.APP_ORIGIN}/api/rpc?oauth=callback`;
        if (oauth === 'start') {
          const state = randomBytes(24).toString('hex');
          const verifier = randomBytes(32).toString('base64url');
          const challenge = createHash('sha256').update(verifier).digest('base64url');
          const target = new URL('https://accounts.google.com/o/oauth2/v2/auth');
          target.search = new URLSearchParams({client_id: config.GOOGLE_CLIENT_ID, redirect_uri: redirect, response_type: 'code', scope: 'openid', state, nonce: state, code_challenge: challenge, code_challenge_method: 'S256', hd: config.GOOGLE_HOSTED_DOMAIN, prompt: 'select_account'}).toString();
          return new Response(null, {status: 302, headers: {Location: target.href, 'Set-Cookie': cookie('oauth', `${state}.${verifier}`, 600, secure), 'Cache-Control': 'no-store'}});
        }
        if (oauth !== 'callback') throw new AppError('INVALID', 'Workspace 인증 경로를 확인해 주세요.');
        const state = url.searchParams.get('state'), code = url.searchParams.get('code');
        const headers = new Headers({Location: '/?workspace=failed', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'});
        headers.append('Set-Cookie', cookie('oauth', '', 0, secure));
        const [expected, verifier] = (cookies(request)[cookieName('oauth', secure)] ?? '').split('.');
        if (state && code && verifier && same(state, expected)) {
          const token = await fetch('https://oauth2.googleapis.com/token', {method: 'POST', body: new URLSearchParams({client_id: config.GOOGLE_CLIENT_ID, client_secret: config.GOOGLE_CLIENT_SECRET, redirect_uri: redirect, code, code_verifier: verifier, grant_type: 'authorization_code'}), signal: AbortSignal.timeout(10000)});
          if (token.ok) {
            const {id_token: idToken} = await token.json();
            if (await googleDomain(idToken, config, state)) {
              const {session} = await login(request, 'gateLogin', {}, 'workspace');
              if (session) { headers.append('Set-Cookie', session); headers.set('Location', '/'); }
            }
          }
        }
        return new Response(null, {status: 302, headers});
      }
      if (request.method !== 'POST') return new Response(null, {status: 405, headers: {Allow: 'POST', 'Cache-Control': 'no-store'}});
      const origin = request.headers.get('origin');
      if (origin !== (config.APP_ORIGIN || url.origin) || !request.headers.get('content-type')?.startsWith('application/json')) throw new AppError('FORBIDDEN', '같은 사이트에서만 요청할 수 있습니다.');
      if (Number(request.headers.get('content-length')) > 4100000) throw new AppError('INVALID', '파일이 너무 큽니다. 데이터를 나누어 처리해 주세요.');
      const raw = await request.text();
      if (Buffer.byteLength(raw) > 4100000) throw new AppError('INVALID', '파일이 너무 큽니다. 데이터를 나누어 처리해 주세요.');
      let payload;
      try { payload = JSON.parse(raw); } catch { throw new AppError('INVALID', '요청 형식을 확인해 주세요.'); }
      const {action, input = {}} = payload ?? {};
      if (!allowed.has(action) || !input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('INVALID', '지원하는 기능을 선택해 주세요.');
      if (loginRoles[action]) {
        let proof = '';
        if (action === 'adminLogin' && (demo ? same(input.code, config.DEMO_ADMIN) : await checkPassword(input.code, config.ADMIN_PASSWORD_HASH))) proof = 'admin';
        if (action === 'gateLogin' && (demo ? same(input.code, config.DEMO_GATE) : await checkPassword(input.code, config.SCHOOL_CODE_HASH))) proof = 'school';
        const {result, session} = await login(request, action, action === 'userLogin' ? {code: input.code} : {}, proof);
        return response(result, session ? {'Set-Cookie': session} : {});
      }
      const result = await transport({action, input, auth: baseAuth(request)}, config);
      if (action === 'logout' && result.ok) return response(result, {'Set-Cookie': cookie(['admin', 'gate'].includes(input.role) ? input.role : 'user', '', 0, secure)});
      if (action === 'revokeAdmins' && result.ok) return response(result, {'Set-Cookie': cookie('admin', '', 0, secure)});
      return response(result);
    } catch (error) { return failure(error); }
  };
}

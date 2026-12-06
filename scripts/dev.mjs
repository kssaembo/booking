import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {callGas, createGateway} from '../server/transport.mjs';
import {demoConfig, demoTransport} from './demo.mjs';

const base = fileURLToPath(new URL('../', import.meta.url));
const demo = !process.argv.includes('--live');
const port = Number(process.env.PORT ?? 4173);
const gateway = demo ? createGateway(demoConfig, await demoTransport(join(base, '.demo-data.json')), {demo, secure: false}) : createGateway(process.env, callGas, {secure: false});
const types = {'.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml'};
createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/api/rpc') {
      const options = {method: req.method, headers: req.headers};
      if (req.method === 'POST') { options.body = req; options.duplex = 'half'; }
      const result = await gateway(new Request(url, options));
      for (const [key, value] of result.headers) if (key !== 'set-cookie') res.setHeader(key, value);
      if (result.headers.has('set-cookie')) res.setHeader('Set-Cookie', result.headers.getSetCookie());
      res.writeHead(result.status).end(Buffer.from(await result.arrayBuffer()));
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
    const shared = url.pathname.startsWith('/shared/');
    const vendor = url.pathname.startsWith('/vendor/');
    const folder = resolve(base, shared ? 'shared' : vendor ? 'dist' : 'public');
    const name = decodeURIComponent(shared ? url.pathname.slice(8) : url.pathname.slice(1)) || 'index.html';
    const file = resolve(folder, name);
    if (!file.startsWith(folder + sep) || (shared && !['model.mjs', 'recurrence.mjs'].includes(name))) { res.writeHead(404).end(); return; }
    const bytes = await readFile(file);
    res.writeHead(200, {'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store'}).end(req.method === 'HEAD' ? undefined : bytes);
  } catch (error) { res.writeHead(error.code === 'ENOENT' ? 404 : 500).end(); }
}).listen(port, '127.0.0.1', () => console.log(`특별실 예약 · ${demo ? '데모' : '운영 연결'} · http://127.0.0.1:${port}`));

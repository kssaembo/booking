import './document-assets.mjs';
import {cp, mkdir, readFile, writeFile} from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const path = file => new URL(file, root);
await mkdir(path('dist/shared/'), {recursive: true});
await mkdir(path('gas-dist/'), {recursive: true});
await cp(path('public/'), path('dist/'), {recursive: true});
for (const name of ['model.mjs', 'recurrence.mjs']) await cp(path('shared/' + name), path('dist/shared/' + name));
const modules = await Promise.all(['shared/model.mjs', 'shared/recurrence.mjs', 'shared/engine.mjs', 'gas/gateway.gs'].map(file => readFile(path(file), 'utf8')));
const code = modules.map(module => module.replace(/^import\s+.*;\r?\n/gm, '').replace(/^export\s+/gm, '')).join('\n');
await writeFile(path('gas-dist/Code.gs'), code);
await cp(path('gas/appsscript.json'), path('gas-dist/appsscript.json'));
console.log('dist/ 및 gas-dist/ 준비 완료');

import {randomBytes} from 'node:crypto';
import {Writable} from 'node:stream';
import {createInterface} from 'node:readline/promises';
import {passwordHash} from '../server/transport.mjs';

const type = process.argv[2];
if (type === 'key') console.log(randomBytes(48).toString('hex'));
else if (['admin', 'school'].includes(type)) {
  if (!process.stdin.isTTY) throw new Error('터미널에서 직접 실행해 주세요.');
  const hidden = new Writable({write(chunk, encoding, done) { done(); }});
  process.stdout.write('새 비밀 문구를 입력하고 Enter를 누르세요 (12자 이상, 입력 숨김). ');
  const terminal = createInterface({input: process.stdin, output: hidden, terminal: true});
  try {
    const value = await terminal.question('');
    process.stdout.write('\n');
    if (value.length < 12 || value.length > 256) throw new Error('12~256자로 입력해 주세요.');
    console.log(`${type === 'admin' ? 'ADMIN_PASSWORD_HASH' : 'SCHOOL_CODE_HASH'}=${await passwordHash(value)}`);
  } finally { terminal.close(); }
} else console.log('npm run secret -- key | admin | school');

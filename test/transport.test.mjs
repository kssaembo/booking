import assert from 'node:assert/strict';
import test from 'node:test';
import {callGas, keyed} from '../server/transport.mjs';

test('Workspace 배포 주소를 공통 주소로 호출하고 Google의 응답 리디렉션을 따른다', async context => {
  const key = 'a'.repeat(48);
  const request = {action: 'view', input: {from: '2027-03-02'}, auth: {}};
  const responseUrl = 'https://script.googleusercontent.com/macros/echo?example=1';
  const fetch = context.mock.method(globalThis, 'fetch', async (url, options) => {
    if (options.method === 'POST') {
      assert.equal(url, 'https://script.google.com/macros/s/test-deploy/exec');
      assert.equal(options.redirect, 'manual');
      const {time, nonce, body, sig} = JSON.parse(options.body);
      assert.deepEqual(JSON.parse(body), request);
      assert.equal(sig, keyed(`${time}\n${nonce}\n${body}`, key));
      return new Response(null, {status: 302, headers: {Location: responseUrl}});
    }
    assert.equal(String(url), responseUrl);
    return Response.json({ok: true, data: {canSee: true}});
  });
  const response = await callGas(request, {GAS_URL: 'https://script.google.com/a/macros/school.example/s/test-deploy/exec', RPC_SECRET: key});
  assert.deepEqual(response, {ok: true, data: {canSee: true}});
  assert.equal(fetch.mock.callCount(), 2);
});

test('웹 앱 실행 주소 형식을 확인한 뒤 요청을 보낸다', async context => {
  const fetch = context.mock.method(globalThis, 'fetch', async () => assert.fail('요청을 보내면 안 됩니다.'));
  const config = {RPC_SECRET: 'b'.repeat(48), GAS_URL: 'https://script.google.com/macros/s/test-deploy/dev'};
  await assert.rejects(callGas({action: 'view'}, config), {code: 'SERVER'});
  assert.equal(fetch.mock.callCount(), 0);
});

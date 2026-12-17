'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const extract = require('../services/llm');
const conf = {
  llm_provider: 'gigachat',
  gigachat_key: 'Basic demo',
  gigachat_scope: 'GIGACHAT_API_B2B',
  llm_api_url: 'https://unused.example.com/',
  llm_credential_key: 'legacy',
};
const text = [{ page: 1, text: 'sample' }];
const ok = { status: 200, data: { choices: [{ message: { content: '{"fields":[{"index":1}]}' } }] } };
function mock(t, fn) {
  const previous = axios.defaults.adapter;
  t.after(() => {
    axios.defaults.adapter = previous;
  });
  axios.defaults.adapter = fn;
}
test('OAuth scoped cache shares concurrent exchanges and refreshes on expiry and 401', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const requests = [];
  let count = 0,
    unauthorized = false;
  mock(t, async (req) => {
    requests.push(req);
    if (req.url.endsWith('/oauth'))
      return { status: 200, data: { access_token: 'token' + ++count, expires_at: Date.now() + 1800000 } };
    if (unauthorized) {
      unauthorized = false;
      return { status: 401 };
    }
    return ok;
  });
  const run = (p = conf) => extract(p, [], text);
  await Promise.all([run(), run()]);
  assert.equal(count, 1);
  assert.equal(requests[0].headers.Authorization, 'Basic demo');
  assert.match(requests[0].headers.RqUID, /^[a-f0-9-]{36}$/);
  assert.equal(requests[0].data, 'scope=GIGACHAT_API_B2B');
  assert.equal(requests[1].headers.Authorization, 'Bearer token1');
  assert.equal(requests[1].url, 'https://api.giga.chat/v1/chat/completions');
  assert.equal(typeof JSON.parse(requests[1].data).messages[1].content, 'string');
  t.mock.timers.tick(29 * 60000);
  await run();
  assert.equal(count, 2);
  unauthorized = true;
  await run();
  assert.equal(requests.at(-1).headers.Authorization, 'Bearer token3');
  await run({ ...conf, gigachat_scope: 'GIGACHAT_API_CORP' });
  await run({ ...conf, gigachat_key: 'other' });
  assert.equal(count, 5);
});
test('GigaChat uploads PNG once for both JSON attempts and deletes on failure', async (t) => {
  const calls = [];
  mock(t, async (r) => {
    calls.push(r);
    if (r.url.endsWith('/oauth')) return { status: 200, data: { access_token: 'scan' } };
    if (r.url.endsWith('/files')) return { status: 200, data: { id: 'scan-id' } };
    return { status: 200, data: {} };
  });
  const image = { page: 1, image: 'YWJj' };
  await assert.rejects(extract(conf, [], Array(11).fill(image)), /10 изображений/);
  assert.equal(calls.length, 0);
  await assert.rejects(extract({ ...conf, gigachat_key: 'scan-key' }, [], [image]), /JSON/);
  assert.equal(calls.length, 5);
  assert.equal(calls[1].data.get('purpose'), 'general');
  assert.equal(calls[1].data.get('file').type, 'image/png');
  assert.deepEqual(JSON.parse(calls[2].data).messages[1].attachments, ['scan-id']);
  assert.match(calls[4].url, /files\/scan-id\/delete$/);
});
test('legacy Basic and Bearer settings never send GigaChat credentials', async (t) => {
  const calls = [];
  mock(t, async (r) => {
    calls.push(r);
    return ok;
  });
  await extract({ ...conf, llm_provider: undefined }, [], text);
  await extract({ ...conf, llm_provider: 'openai', llm_credential_user: 'user' }, [], text);
  assert.equal(calls[0].headers.Authorization, 'Bearer legacy');
  assert.equal(calls[1].headers.Authorization, 'Basic ' + Buffer.from('user:legacy').toString('base64'));
  assert.equal(calls[1].url, 'https://unused.example.com/');
});

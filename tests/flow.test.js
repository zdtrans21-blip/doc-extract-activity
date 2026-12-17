const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const sharp = require('sharp');
const { handle } = require('../handler');
const { app } = require('../index');

test('mocked Bitrix and LLM: image, invalid JSON retry, report, callback on error', async (t) => {
  const adapter = axios.defaults.adapter;
  t.after(() => {
    axios.defaults.adapter = adapter;
  });
  const image = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  let llm = 0;
  const sent = [];
  axios.defaults.adapter = async (opt) => {
    const url = new URL(opt.url),
      data = opt.data ? JSON.parse(opt.data) : {};
    const result = (value) => ({ data: { result: value }, status: 200, headers: {} });
    if (url.pathname.includes('crm.item.fields'))
      return result({ fields: { title: { type: 'string' }, ufCrm1File: { type: 'file' } } });
    if (url.pathname.includes('crm.item.get'))
      return result({ item: { id: 2, ufCrm1File: { urlMachine: '/sample.png' } } });
    if (url.pathname === '/sample.png') {
      assert.equal(url.searchParams.get('auth'), 'fake-token');
      return { data: image, status: 200, headers: {} };
    }
    if (url.hostname === 'model.example.org') {
      llm++;
      assert.equal(data.messages[1].content[1].image_url.detail, 'high');
      assert.equal(opt.headers.Authorization, 'Bearer fake-model');
      const content =
        llm === 1
          ? 'wrong'
          : JSON.stringify({
              fields: [{ index: 1, value: 'Договор 20', confidence: 0.92, page: 1, evidence: '№ 20' }],
            });
      return { data: { choices: [{ message: { content } }] }, status: 200, headers: {} };
    }
    if (url.pathname.includes('bizproc.event.send')) {
      assert.equal(data.event_token, 'evt');
      assert.equal(data.auth, 'fake-token');
      sent.push(data.return_values);
      return result(true);
    }
    throw Error('unexpected request');
  };
  const body = {
    document_id: ['crm', 'Dynamic', 'DYNAMIC_1040_2'],
    auth: { access_token: 'fake-token', domain: 'aslz.bitrix24.ru' },
    event_token: 'evt',
    properties: {
      fields_config: JSON.stringify({
        version: 1,
        fields: [{ type: 'string', target: 'TITLE', prompt: 'Номер' }],
      }),
      source_file_field: 'UF_CRM_1_FILE',
      llm_api_url: 'https://model.example.org/v1/chat/completions',
      llm_credential_key: 'fake-model',
      write_mode: 'dry_run',
    },
  };
  await handle(body);
  assert.equal(llm, 2);
  assert.equal(sent[0].status, 'success');
  assert.match(sent[0].report, /Договор 20/);
  body.properties.fields_config = '{';
  await handle(body);
  assert.equal(sent[1].status, 'error');
  assert.equal(llm, 2);

  body.code = 'doc_extract_native';
  Object.assign(body.properties, {
    FIELD_RULES_10: 'TITLE | Номер',
    TIMEOUT_MINUTES: '1',
    write_mode: 'write',
  });
  const adapterBeforeTimeout = axios.defaults.adapter;
  const started = Promise.withResolvers();
  const late = Promise.withResolvers();
  let writes = 0;
  axios.defaults.adapter = async (opt) => {
    if (opt.url.includes('crm.item.update')) writes++;
    if (opt.url.includes('model.example.org')) {
      started.resolve(opt.signal);
      return late.promise;
    }
    return adapterBeforeTimeout(opt);
  };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = handle(body);
  const signal = await started.promise;
  t.mock.timers.tick(59999);
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(1);
  await pending;
  assert.equal(signal.aborted, true);
  assert.equal(sent[2].status, 'error');
  assert.match(sent[2].error_message, /ожидания OCR.*1 мин/);
  late.resolve({
    data: { choices: [{ message: { content: '{"fields":[{"index":1,"value":"late","confidence":1}]}' } }] },
  });
  await new Promise(setImmediate);
  assert.equal(writes, 0);
  assert.equal(sent.length, 3);
  body.properties.TIMEOUT_MINUTES = '0';
  await handle(body);
  assert.match(sent[3].error_message, /от 1 до 60/);
});
test('standard form supports 100 distinct targets and rejects 101', () => {
  const { nativeRows } = require('../handler');
  const rules = Array.from({ length: 100 }, (_, i) => 'UF_CRM_1_' + i + ' | Значение ' + i).join('\n');
  assert.equal(nativeRows(rules, new Map()).length, 100);
  assert.throws(() => nativeRows(rules + '\nTITLE | Номер', new Map()), /максимум 100/);
});
test('settings routes never echo authentication tokens', async (t) => {
  const listener = app.listen(0, '127.0.0.1');
  t.after(() => listener.close());
  await new Promise((resolve) => listener.once('listening', resolve));
  const base = 'http://127.0.0.1:' + listener.address().port;
  const res = await fetch(base + '/settings', {
    method: 'POST',
    body: new URLSearchParams({
      AUTH_ID: 'private-value',
      PLACEMENT_OPTIONS: JSON.stringify({ current_values: { llm_credential_key: 'private-key' } }),
    }),
  });
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.doesNotMatch(html, /private-value|private-key|STATE_JSON/);
  assert.match(html, /Добавить поле/);
});

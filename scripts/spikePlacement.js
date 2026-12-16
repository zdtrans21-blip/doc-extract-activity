'use strict';
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const api = 'https://vibecode.bitrix24.tech/v1';
const key = process.env.VIBE_APP_KEY;
const app = process.env.APP_URL || 'https://app-26e8e4522d19.vibecode.bitrix24.tech';
const code = 'placement_spike';
const label = { ru: 'Проверка окна настроек OCR', en: 'OCR settings test' };
const body = {
  code,
  name: label,
  description: label,
  handler: app + '/handler',
  placementHandler: app + '/settings',
  usePlacement: 'Y',
  useSubscription: 'Y',
  authUserId: 1,
  properties: { fields_config: { Name: 'Настройки', Type: 'text', Required: 'N' } },
  returnProperties: { received: { Name: 'Полученные настройки', Type: 'text' } },
};
async function session() {
  if (process.env.VIBE_APP_SESSION_TOKEN) return process.env.VIBE_APP_SESSION_TOKEN;
  const query = new URLSearchParams({ app_key: key, state: randomUUID() });
  const options = { redirect: 'manual', signal: AbortSignal.timeout(30000) };
  const res = await fetch(api + '/oauth/authorize?' + query, options);
  const link = new URL(res.headers.get('location'));
  if (link.origin !== 'https://aslz.bitrix24.ru' || link.href.includes(key)) throw Error();
  console.log('Подтвердите вход в Битрикс24', link.href);
  for (let i = 0; i < 120; i++) {
    await sleep(3000);
    const poll = await fetch(api + '/oauth/poll?' + query, {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    const data = await poll.json();
    if (data.status === 'complete' && data.access_token) return data.access_token;
    if (data.status !== 'pending') break;
  }
  throw Error();
}
async function main(action) {
  if (!key?.startsWith('vibe_app_') || !['install', 'remove', 'check'].includes(action)) throw Error();
  const me = await fetch(api + '/me', {
    headers: { 'X-Api-Key': key },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  const { data } = await me.json();
  if (
    !me.ok ||
    data?.portal !== 'aslz.bitrix24.ru' ||
    data.app?.id !== '446d65f8-c4cb-4478-b5fa-d7414e235e9c'
  ) {
    console.error('Для этого сервера используйте ключ OCR spec_by_cells из server-auth/.env.');
    process.exitCode = 1;
    return;
  }
  const token = await session();
  async function request(method) {
    const path = '/bizproc-activities' + (['GET', 'POST'].includes(method) ? '' : '/' + code);
    const res = await fetch(api + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: { 'X-Api-Key': key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: ['PATCH', 'POST'].includes(method) ? JSON.stringify(body) : undefined,
    });
    console.log(method, code, res.status);
    if (!res.ok) {
      const failure = await res.json().catch(() => null);
      const reason = failure?.error?.code;
      if (/^[A-Z0-9_]+$/.test(reason || '')) console.error(reason);
      console.error('Request ID', res.headers.get('x-request-id'));
    }
    if (method === 'GET' && res.ok) {
      const { data } = await res.json();
      const found = Array.isArray(data) && data.includes(code);
      console.log(found ? 'Действие зарегистрировано' : 'Код не найден');
      if (!found) process.exitCode = 1;
    }
    return res.status;
  }
  let status = await request({ install: 'PATCH', remove: 'DELETE', check: 'GET' }[action]);
  if (action === 'install' && status === 404) status = await request('POST');
  if (status < 200 || status >= 300) process.exitCode = 1;
}
if (require.main === module)
  main(process.argv[2]).catch(() => {
    console.error('Проверьте ключ приложения, OAuth и соединение с VibeCode.');
    process.exitCode = 1;
  });
module.exports = { body, session };

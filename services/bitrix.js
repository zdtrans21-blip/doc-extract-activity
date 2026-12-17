'use strict';
const axios = require('axios');
const https = require('node:https');
const dns = require('node:dns');
const ip = require('ipaddr.js');
const wait = require('node:timers/promises').setTimeout;
const { AsyncLocalStorage } = require('node:async_hooks');
const cancellation = new AsyncLocalStorage();
const domain = 'aslz.bitrix24.ru';
const origin = 'https://' + domain;
class PublicError extends Error {}
async function withTimeout(minutes, task) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new PublicError(
        'Превышено время ожидания OCR (' + minutes + ' мин). Проверьте поля перед повторным запуском.',
      );
      reject(error);
      controller.abort(error);
    }, minutes * 60000);
  });
  try {
    return await Promise.race([cancellation.run(controller.signal, task), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
function safeUrl(input) {
  let u;
  try {
    u = new URL(input);
  } catch {}
  if (
    !u ||
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.port ||
    ip.isValid(u.hostname.replace(/[\[\]]/g, ''))
  )
    throw new PublicError('Требуется HTTPS-ссылка на общедоступный домен');
  return u;
}
const agent = new https.Agent({
  lookup(host, opts, cb) {
    dns.lookup(host, { all: true }, (err, records) => {
      if (err) return cb(err);
      if (!records.length || records.some((x) => ip.process(x.address).range() !== 'unicast'))
        return cb(new Error('address blocked'));
      return opts.all ? cb(null, records) : cb(null, records[0].address, records[0].family);
    });
  },
});
async function request(url, options = {}, label = 'Запрос', retries = 3) {
  safeUrl(url);
  const signal = cancellation.getStore();
  for (let i = 0; ; i++) {
    signal?.throwIfAborted();
    try {
      const r = await axios({
        url: String(url),
        timeout: 30000,
        maxContentLength: 32 * 1024 * 1024,
        ...options,
        signal,
        httpsAgent: agent,
        proxy: false,
        maxRedirects: 0,
      });
      return r;
    } catch (e) {
      const status = e.response?.status;
      if (i < retries && (status === 429 || status >= 500)) {
        await wait(500 * 2 ** i, undefined, { signal });
        continue;
      }
      const code = e.response?.data?.error;
      const desc = e.response?.data?.error_description;
      const detail =
        label.startsWith('crm.') && typeof code === 'string' ? sanitize(code + ' ' + (desc || '')) : '';
      throw new PublicError(label + ' — ' + (status ? 'HTTP ' + status : 'сеть или тайм-аут') + ' ' + detail);
    }
  }
}
function sanitize(text) {
  return String(text)
    .replace(/https?:\/\/\S+|(?:auth|token|key)\s*[=:]\s*\S+|[A-Za-z0-9_-]{28,}/gi, '***')
    .slice(0, 230);
}
function client(auth) {
  if (auth?.domain !== domain || !auth.access_token)
    throw new PublicError('Отсутствует авторизация Битрикс24');
  async function call(method, params = {}, retry = 3) {
    const { data } = await request(
      origin + '/rest/' + method + '.json',
      { method: 'POST', data: { ...params, auth: auth.access_token } },
      method,
      retry,
    );
    if (data?.error || data?.result == null || data.result === false)
      throw new PublicError(
        method + ' — ' + sanitize((data?.error || 'Нет результата') + ' ' + (data?.error_description || '')),
      );
    return data.result;
  }
  async function download(input, fromPortal = false) {
    let url = safeUrl(fromPortal ? new URL(input, origin) : input);
    if (fromPortal && url.origin === origin) url.searchParams.set('auth', auth.access_token);
    for (let hop = 0; hop <= 4; hop++) {
      const r = await request(
        url,
        {
          responseType: 'arraybuffer',
          validateStatus: (s) => s === 200 || [301, 302, 303, 307, 308].includes(s),
        },
        'Скачивание файла',
      );
      if (r.status === 200) return Buffer.from(r.data);
      url = safeUrl(new URL(r.headers.location, url));
      if (url.origin !== origin) url.searchParams.delete('auth');
    }
    throw new PublicError('Слишком много перенаправлений при скачивании');
  }
  return { call, download };
}
module.exports = {
  client,
  request,
  PublicError,
  origin,
  safeUrl,
  withTimeout,
  currentSignal: () => cancellation.getStore(),
};

'use strict';
const axios = require('axios');
const { randomUUID, createHash } = require('node:crypto');
const { PublicError, currentSignal } = require('./bitrix');
const httpsAgent = new (require('node:https').Agent)({
  ca: require('node:fs').readFileSync(require('node:path').join(__dirname, 'gigachat-ca.pem')),
});
const oauth = 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth';
const base = 'https://api.giga.chat/v1';
const cache = new Map();

async function post(url, data, headers, signal, timeout = 30000) {
  signal?.throwIfAborted();
  try {
    return await axios({
      method: 'POST',
      url,
      data,
      headers,
      signal,
      timeout,
      httpsAgent,
      proxy: false,
      maxRedirects: 0,
      maxContentLength: 32 * 1024 * 1024,
      validateStatus: () => true,
    });
  } catch {
    throw new PublicError('GigaChat — ошибка сети, TLS или тайм-аут');
  }
}
function checked(response, name) {
  if (response.status >= 200 && response.status < 300) return response.data;
  const hint = response.status === 401 || response.status === 403 ? '. Проверьте ключ и тип доступа' : '';
  throw new PublicError(name + ' — HTTP ' + response.status + hint);
}
async function authorize(key, scope, id) {
  const now = Date.now();
  for (const [k, v] of cache) if (v.expires <= now + 60000) cache.delete(k);
  if (cache.has(id)) return cache.get(id).promise;
  const entry = { expires: now + 1800000 };
  // Concurrent jobs share only the short OAuth exchange, never the document request.
  entry.promise = post(
    oauth,
    new URLSearchParams({ scope }).toString(),
    {
      Authorization: 'Basic ' + key,
      RqUID: randomUUID(),
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    AbortSignal.timeout(15000),
    15000,
  )
    .then((response) => {
      const data = checked(response, 'GigaChat OAuth');
      if (!data?.access_token) throw new PublicError('GigaChat не вернул токен доступа');
      if (Number(data.expires_at)) entry.expires = Math.min(entry.expires, Number(data.expires_at));
      entry.token = data.access_token;
      return entry.token;
    })
    .catch((e) => {
      if (cache.get(id) === entry) cache.delete(id);
      throw e;
    });
  if (cache.size >= 100) cache.delete(cache.keys().next().value);
  cache.set(id, entry);
  return entry.promise;
}

module.exports = async function giga(p, messages, temperature, parse) {
  const key = (String(p.gigachat_key || '').trim() || process.env.GIGACHAT_AUTH_KEY || '')
    .trim()
    .replace(/^Basic\s+/i, '');
  if (!key || /\s/.test(key))
    throw new PublicError('Укажите ключ авторизации GigaChat или GIGACHAT_AUTH_KEY');
  const scope = p.gigachat_scope || 'GIGACHAT_API_PERS';
  if (!['GIGACHAT_API_PERS', 'GIGACHAT_API_B2B', 'GIGACHAT_API_CORP'].includes(scope))
    throw new PublicError('Неверный тип доступа GigaChat');
  const id = createHash('sha256')
    .update(scope + ':' + key)
    .digest('hex');
  const signal = currentSignal();
  async function call(path, data, timeout) {
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      const token = await authorize(key, scope, id);
      const response = await post(base + path, data, { Authorization: 'Bearer ' + token }, signal, timeout);
      if (response.status !== 401) return checked(response, 'GigaChat ' + path);
      if (cache.get(id)?.token === token) cache.delete(id);
      if (attempt) return checked(response, 'GigaChat');
    }
  }
  const parts = messages[1].content;
  const images = parts.filter((x) => x.type === 'image_url');
  if (images.length > 10) throw new PublicError('GigaChat принимает до 10 изображений. Разделите документ.');
  const files = images.map((x) => Buffer.from(x.image_url.url.split(',')[1], 'base64'));
  if (files.some((f) => f.length > 15000000) || files.reduce((n, f) => n + f.length, 0) >= 80000000)
    throw new PublicError('GigaChat — до 15 МБ на изображение и менее 80 МБ суммарно');
  let number = 0;
  messages[1].content = parts.map((x) => (x.type === 'text' ? x.text : 'Вложение №' + ++number)).join('\n');
  const attachments = [];
  try {
    for (const file of files) {
      const form = new FormData();
      form.append('purpose', 'general');
      form.append('file', new Blob([file], { type: 'image/png' }), randomUUID() + '.png');
      const uploaded = await call('/files', form);
      if (!uploaded?.id) throw new PublicError('GigaChat не вернул ID изображения');
      attachments.push(uploaded.id);
    }
    if (attachments.length) messages[1].attachments = attachments;
    const model = String(p.gigachat_model || '').trim() || 'GigaChat-2-Pro';
    return await parse(() =>
      call('/chat/completions', { model, messages, temperature: temperature || 0.01 }, 120000),
    );
  } finally {
    // A cancelled OCR job must still be able to remove its temporary uploads.
    const cleanup = AbortSignal.timeout(10000);
    await Promise.all(
      attachments.map(async (file) => {
        try {
          const token = await authorize(key, scope, id);
          checked(
            await post(
              base + '/files/' + encodeURIComponent(file) + '/delete',
              undefined,
              { Authorization: 'Bearer ' + token },
              cleanup,
              10000,
            ),
            'GigaChat',
          );
        } catch {
          console.warn('[ocr] GigaChat file cleanup failed');
        }
      }),
    );
  }
};

'use strict';

// Этап 0 (spike): проверка окна настроек активити (USE_PLACEMENT) через VibeCode.
// После подтверждения этот файл заменяется полноценным приложением.

const express = require('express');
const axios = require('axios');

const app = express();
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(express.json({ limit: '5mb' }));

const SECRET_KEYS = /^(api_key|llm_key|token|auth_id|refresh_id|access_token|refresh_token|application_token|member_id|auth|AUTH_ID|REFRESH_ID)$/i;

function redact(value, depth = 0) {
  if (depth > 10) return '[omitted]';
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SECRET_KEYS.test(k) ? '[REDACTED]' : redact(v, depth + 1);
  }
  return out;
}

function safeJsonForScript(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

app.get('/', (req, res) => {
  res.type('html').send('<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="icon" href="/_gw/icon"><title>doc-extract-activity</title></head><body style="font-family:sans-serif;padding:24px"><h3>doc-extract-activity: spike</h3><p>OK</p></body></html>');
});

app.get('/health', (req, res) => res.json({ ok: true, stage: 'spike' }));

// Окно настроек ноды: Битрикс24 открывает его POST-запросом (urlencoded) в слайдере дизайнера.
app.all('/settings', (req, res) => {
  const body = req.body || {};
  const query = req.query || {};
  let placementOptions = body.PLACEMENT_OPTIONS || query.placement_options || query.PLACEMENT_OPTIONS || null;
  let parsed = null;
  if (placementOptions && typeof placementOptions === 'object') parsed = placementOptions;
  if (typeof placementOptions === 'string') {
    try { parsed = JSON.parse(placementOptions); } catch { parsed = null; }
  }
  const view = {
    method: req.method,
    contentType: req.headers['content-type'] || null,
    bodyKeys: Object.keys(body),
    queryKeys: Object.keys(query),
    PLACEMENT: body.PLACEMENT || query.placement || null,
    DOMAIN: body.DOMAIN || query.DOMAIN || null,
    hasAUTH_ID: Boolean(body.AUTH_ID),
    vibeHeaders: Object.keys(req.headers).filter((h) => h.startsWith('x-vibe-')),
    PLACEMENT_OPTIONS_parsed: parsed ? redact(parsed) : null,
    PLACEMENT_OPTIONS_raw: parsed ? null : placementOptions,
  };
  console.log('[spike/settings] incoming:', JSON.stringify({ method: view.method, optionKeys: Object.keys(parsed || {}) }));
  res.removeHeader('X-Frame-Options');
  res.type('html').send(`<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><link rel="icon" href="/_gw/icon">
<title>placement_spike</title>
<script src="//api.bitrix24.com/api/v1/"></script>
<style>body{font-family:Arial,sans-serif;font-size:13px;padding:12px;color:#333}pre{background:#f5f7f8;border:1px solid #dfe3e6;padding:8px;white-space:pre-wrap;word-break:break-all;max-height:420px;overflow:auto}button{background:#2fc6f6;border:0;color:#fff;padding:8px 14px;border-radius:4px;cursor:pointer;margin:4px 4px 4px 0}#status{font-weight:bold}</style>
</head><body>
<style>
body{margin:0;color:#24334b}button{background:#0766b1;padding:11px 14px;font-weight:bold}
button:hover{background:#05477a}button:active{transform:translateY(1px)}
button:focus-visible{outline:3px solid #ffab2e}summary{cursor:pointer;color:#075d98}
#result{border-left:3px solid #0766b1;padding:8px;line-height:1.45;margin:6px 0}
pre{max-height:160px}#reload{background:#44566b}
</style>
<button id="save" type="button">Передать тестовую метку</button>
<span id="status">Подключение…</span>
<div id="result" role="status" aria-live="polite">Метка ещё не отправлена.</div>
<details><summary>Данные настройки</summary>
<button id="reload" type="button">Перечитать placement.info()</button>
<p>Запрос сервера</p><pre id="server"></pre>
<p>BX24.placement.info()</p><pre id="info">—</pre></details>
<script>
var SERVER_VIEW = ${safeJsonForScript(view)};
document.getElementById('server').textContent = JSON.stringify(SERVER_VIEW, null, 2);
function show(id, v){ document.getElementById(id).textContent = typeof v === 'string' ? v : JSON.stringify(v, null, 2); }
function readInfo(){ try { var i = BX24.placement.info(); show('info', i); } catch (e) { show('info', 'Ошибка: ' + e.message); } }
var inited = false, attempt = 0;
function fit(){ if(inited && BX24.resizeWindow) BX24.resizeWindow(document.body.clientWidth, document.body.offsetHeight + 12); }
document.querySelector('details').ontoggle = fit;
function ready(){
  inited = true;
  show('status', 'BX24.init OK');
  readInfo();
  var opts = SERVER_VIEW.PLACEMENT_OPTIONS_parsed || {};
  var saved = (opts.current_values || {}).fields_config;
  if (saved) {
    try {
      if (typeof saved === 'string' && saved.startsWith('OCR1_')) {
        saved = new TextDecoder().decode(Uint8Array.from(atob(saved.slice(5).replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0)));
      }
      saved = JSON.parse(saved);
    } catch (_) {}
    show('result', saved.spike && saved.savedAt ? 'Сохранённая метка: ' + saved.savedAt : 'В действии уже есть настройка.');
  }
  fit();
}
setTimeout(function(){ if (!inited) show('status', 'BX24.init не завершился за 5 с'); }, 5000);
if (window.BX24) {
  BX24.init(ready);
} else { show('status', 'BX24 SDK не загрузился'); }
document.getElementById('reload').onclick = readInfo;
document.getElementById('save').onclick = function(){
  var id = ++attempt;
  show('result', 'Нажатие принято. Проверяю связь с Битрикс24…');
  if (!inited) { show('result', 'Нет связи с Битрикс24. Откройте настройки ещё раз.'); return; }
  var stamp = new Date().toISOString();
  var json = JSON.stringify({version:1, spike:true, savedAt:stamp});
  var value = 'OCR1_' + btoa(Array.from(new TextEncoder().encode(json), c => String.fromCharCode(c)).join(''))
    .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  try {
    var opts = BX24.placement.info().options || {};
    if (!Object.prototype.hasOwnProperty.call(opts.properties || {}, 'fields_config')) throw Error('Нет свойства fields_config');
    var message = 'Метка OCR1 ' + stamp + '. Сохраните действие, затем шаблон БП.';
    show('result', 'Вызван setPropertyValue. ' + message);
    fit();
    BX24.placement.call('setPropertyValue', {fields_config: value}, function(r){
      if (id !== attempt) return;
      show('result', r === false || (r && r.error) ? 'Битрикс24 отклонил значение.' : 'Получен ответ Битрикс24. ' + message);
      fit();
    });
  } catch (e) { show('result', 'Ошибка вызова: ' + e.message); }
};
</script>
</body></html>`);
});

async function sendEvent(domain, accessToken, eventToken, returnValues, logMessage) {
  const url = `https://${domain}/rest/bizproc.event.send.json`;
  const { data } = await axios.post(url, {
    auth: accessToken, event_token: eventToken, log_message: logMessage, return_values: returnValues,
  }, { timeout: 30000 });
  if (data && data.error) throw new Error(`${data.error}: ${data.error_description || ''}`);
  return data.result;
}

function decodeJson(value) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return value; }
}

function inspectSpike(body) {
  const bag = Object.keys(body).find(k => /^properties$/i.test(k));
  const raw = bag && body[bag];
  const decoded = decodeJson(raw);
  const props = decoded && typeof decoded === 'object' ? decoded : {};
  const field = Object.keys(props).find(k => /^fields_?config$/i.test(k));
  let value = field && props[field];
  if (Array.isArray(value) && value.length === 1) value = value[0];
  const encoded = typeof value === 'string' && /^OCR1_[A-Za-z0-9_-]+$/.test(value);
  const data = decodeJson(encoded ? Buffer.from(value.slice(5), 'base64url').toString('utf8') : value);
  const stamp = data?.savedAt;
  const valid = (data?.spike === true || data?.spike === 'true') &&
    typeof stamp === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(stamp);
  const hasConfig = value != null && value !== '';
  return {
    meta: { bag, format: Array.isArray(raw) ? 'array' : typeof raw,
      count: Object.keys(props).length, field, hasConfig, encoded, valid },
    received: valid ? JSON.stringify({fields_config: JSON.stringify({version:1, spike:true, savedAt:stamp})}) : '',
    message: valid ? 'placement_spike: метка получена ' + stamp :
      hasConfig ? 'placement_spike: неверный формат метки' : 'placement_spike: fields_config отсутствует или пуст'
  };
}

app.post('/handler', (req, res) => {
  res.status(200).json({ success: true });
  const body = req.body || {};
  const auth = body.auth || {};
  const spike = inspectSpike(body);
  console.log('[spike/handler] incoming:', JSON.stringify(spike.meta));
  if (!auth.access_token || !body.event_token || auth.domain !== 'aslz.bitrix24.ru') {
    console.error('[spike/handler] нет access_token/event_token/domain — bizproc.event.send невозможен');
    return;
  }
  sendEvent(auth.domain, auth.access_token, body.event_token,
    { received: spike.received }, spike.message)
    .then(() => console.log('[spike/handler] bizproc.event.send OK'))
    .catch((e) => console.error('[spike/handler] bizproc.event.send failed:', e.message));
});

const port = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(port, '0.0.0.0', () => console.log(`doc-extract-activity (spike) listening on ${port}`));
}
module.exports = { inspectSpike };

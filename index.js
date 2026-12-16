'use strict';
const express = require('express');
const path = require('node:path');
const { handle } = require('./handler');
const { client, origin } = require('./services/bitrix');
const app = express();
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: true, limit: '5mb' }), express.json({ limit: '5mb' }));
app.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.set('Content-Security-Policy', 'frame-ancestors ' + origin + ' https://*.vibecode.bitrix24.tech');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.get('/health', (_, res) => res.json({ ok: true, stage: 'ocr' }));
app.get('/', (_, res) =>
  res
    .type('html')
    .send(
      '<!doctype html><meta charset="utf-8"><title>Распознавание документов</title><h2>Распознать документ и заполнить поля</h2><p>Настройте действие в дизайнере бизнес-процесса смарт-процесса.</p>',
    ),
);
app.use('/ui', express.static(path.join(__dirname, 'public/settings'), { index: false }));
app.get('/meta.js', (_, res) => res.sendFile(path.join(__dirname, 'services/fieldsMeta.js')));
app.get('/bindings.js', (_, res) => res.sendFile(path.join(__dirname, 'services/bindings.js')));
app.all('/settings', async (req, res) => {
  const body = req.body || {};
  let opts = body.PLACEMENT_OPTIONS || req.query.PLACEMENT_OPTIONS || {};
  if (typeof opts === 'string') {
    try {
      opts = JSON.parse(opts);
    } catch {
      opts = {};
    }
  }
  const match = String(opts?.document_type?.[2] || '').match(/^DYNAMIC_(\d+)$/);
  let fields = null;
  if (match && body.AUTH_ID) {
    try {
      const api = client({ domain: new URL(origin).hostname, access_token: body.AUTH_ID });
      fields = (await api.call('crm.item.fields', { entityTypeId: Number(match[1]) }, 0)).fields;
    } catch {
      console.warn('[ocr] metadata fallback');
    }
  }
  // The SDK supplies current values inside the placement. Do not echo AUTH_ID.
  const state = { entity: match?.[1], fields, documentFields: opts?.document_fields };
  const json = JSON.stringify(state).replace(/</g, '\\u003c').replace(/&/g, '\\u0026');
  res.type('html').send(
    require('node:fs')
      .readFileSync(path.join(__dirname, 'public/settings/index.html'), 'utf8')
      .replace('STATE_JSON', () => json),
  );
});
app.post(['/handler', '/handler/native'], (req, res) => {
  res.status(200).json({ success: true });
  const body = req.body || {};
  if (!['doc_extract_to_fields', 'doc_extract_native'].includes(body.code)) return;
  handle(body).catch(() => console.error('[ocr] callback failed'));
});
app.use((err, req, res, next) => res.status(400).json({ success: false }));
if (require.main === module) app.listen(process.env.PORT || 3000, '0.0.0.0');
module.exports = { app };

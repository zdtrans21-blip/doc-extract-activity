const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('../handler');
const { load } = require('../services/documentLoader');
const { safeUrl } = require('../services/bitrix');
const fields = ['UF_CRM_1_A', 'UF_CRM_1_B', 'UF_CRM_1_C'].map((target) => ({
  target,
  type: 'string',
  prompt: 'Найти номер',
}));
const config = 'OCR1_' + Buffer.from(JSON.stringify({ version: 1, fields })).toString('base64url');
async function attempt(options = {}, existing = {}, fail = false) {
  const writes = [];
  const api = {
    call: async (method, args) => {
      if (method === 'crm.item.fields')
        return {
          fields: { ufCrm1A: { type: 'string' }, ufCrm1B: { type: 'string' }, ufCrm1C: { type: 'string' } },
        };
      if (method === 'crm.item.get') return { item: existing };
      if (method === 'crm.item.update') {
        writes.push(args.fields);
        if (fail && args.fields.ufCrm1B) throw Error('blocked');
        return { item: { id: 2 } };
      }
      throw Error('unexpected call');
    },
  };
  const res = await run(
    {
      document_id: ['crm', 'Dynamic', 'DYNAMIC_1040_2'],
      properties: {
        fields_config: config,
        source_file_url: 'https://example.com/file.pdf',
        ...options,
      },
    },
    api,
    async () => fields.map((f, i) => ({ index: i + 1, value: 'OK', confidence: i === 2 ? 0.1 : 1 })),
    async () => [],
  );
  return { writes, res };
}
test('dry run never updates CRM or posts comments', async () => {
  const { writes, res } = await attempt({ write_mode: 'dry_run', write_comment: 'Y' });
  assert.equal(writes.length, 0);
  assert.equal(res.fields_ok, 2);
  assert.equal(res.status, 'partial');
  assert.match(res.errors, /low_confidence/);
  assert.equal(res.written_fields, '');
});
test('skip nonempty fields including zero', async () => {
  const { writes, res } = await attempt({}, { ufCrm1A: 0 });
  assert.deepEqual(writes, [{ ufCrm1B: 'OK' }]);
  assert.equal(res.fields_skipped, 1);
});
test('retry failed update per field', async () => {
  const { writes, res } = await attempt({}, {}, true);
  assert.equal(writes.length, 3);
  assert.equal(res.written_fields, 'ufCrm1A');
  assert.match(res.errors, /write_failed/);
});
test('block insecure endpoints', () => {
  for (const url of ['http://example.org', 'https://127.0.0.1/', 'https://[::1]/'])
    assert.throws(() => safeUrl(url));
});
test('PDF with text, forced raster at 300 DPI, page limit', async () => {
  const text = 'Document 112233. '.repeat(10);
  const stream = 'BT /F1 8 Tf 5 50 Td (' + text + ') Tj ET';
  const data = Buffer.from(
    '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n' +
      '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n' +
      '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 720 72] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n' +
      '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n' +
      '5 0 obj << /Length ' +
      stream.length +
      ' >> stream\n' +
      stream +
      '\nendstream\nendobj\ntrailer << /Root 1 0 R /Size 6 >>\n%%EOF',
  );
  const read = async () => data;
  assert.match((await load([read], {}))[0].text, /112233/);
  const raster = await load([read], { vision: 'always' });
  const meta = await require('sharp')(Buffer.from(raster[0].image, 'base64')).metadata();
  assert.equal(meta.width, 3000);
  await assert.rejects(load([read, read], { max_pages: 1 }), /max_pages/);
});

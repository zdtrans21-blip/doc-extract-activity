const test = require('node:test');
const assert = require('node:assert/strict');
const { packBindings } = require('../services/bindings');
const { config, nativeRows } = require('../handler');
const { metaMap } = require('../services/fieldsMeta');
const { sources } = require('../services/documentLoader');

test('expressions are evaluated outside the encoded fields, punctuation preserved', () => {
  const field = {
    target: 'TITLE',
    type: 'string',
    label: '{=Variable:Label}',
    prompt: 'Найди {=Document:TITLE} для {=Variable:Label}',
  };
  const { config: input, values } = packBindings([field], '1234567890abcdef');
  const wire = 'OCR1_' + Buffer.from(JSON.stringify(input)).toString('base64url');
  const resolved = values.replace('{=Document:TITLE}', 'Договор "А"\n№3').replace('{=Variable:Label}', 'ООО');
  const [row] = config(wire, resolved);
  assert.equal(row.label, 'ООО');
  assert.equal(row.prompt, 'Найди Договор "А"\n№3 для ООО');
  assert.throws(() => config(wire, values), /подставить/);
  assert.throws(() => config(wire, ''), /подставить/);
});
test('native dynamic lines derive destination types', () => {
  const meta = metaMap({ title: { type: 'string' }, ufCrm4Amount: { type: 'money' } });
  const rows = nativeRows('!TITLE | Найти номер\nUF_CRM_4_AMOUNT | Сумма | НДС', meta);
  assert.equal(rows[0].required, true);
  assert.equal(rows[1].type, 'money');
  assert.equal(rows[1].prompt, 'Сумма | НДС');
  assert.throws(() => nativeRows('title', meta));
});
test('attached file IDs resolve via CRM, separate Disk IDs via disk.file.get', async () => {
  const meta = metaMap({ ufCrm54Files: { type: 'file' } });
  const calls = [];
  const api = {
    download: async (url) => url,
    call: async (method, { id }) => {
      calls.push(id);
      return { DOWNLOAD_URL: '/disk/' + id };
    },
  };
  const item = { ufCrm54Files: [{ id: 16, urlMachine: '/crm/16' }] };
  const files = await sources(api, { source_file_field: '16', source_file_url: ['18', '19'] }, meta, item);
  assert.deepEqual(calls, ['18', '19']);
  assert.deepEqual(await Promise.all(files.map((read) => read())), ['/crm/16', '/disk/18', '/disk/19']);
  assert.equal((await sources(api, { source_file_field: 'UF_CRM_54_FILES' }, meta, item)).length, 1);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseFieldsConfig } = require('../services/configSchema');
const field = { target: 'UF_CRM_189_PRICE', prompt: 'Итого', type: 'money' };
const config = { version: 1, fields: [field] };
test('Валидный JSON', () => assert.equal(parseFieldsConfig(JSON.stringify(config)).ok, true));
test('Повреждённый JSON', () => assert.equal(parseFieldsConfig('{').ok, false));
test('Неизвестная версия', () => assert.equal(parseFieldsConfig({ ...config, version: 2 }).ok, false));
test('Дубликат в другой записи', () =>
  assert.equal(
    parseFieldsConfig({
      ...config,
      fields: [field, { ...field, target: 'ufCrm189Price' }],
    }).ok,
    false,
  ));

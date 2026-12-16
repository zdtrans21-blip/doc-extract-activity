const test = require('node:test');
const assert = require('node:assert/strict');
const { inspectSpike } = require('../services/spike');

const stamp = '2026-12-16T04:42:15.767Z';
const config = JSON.stringify({ version: 1, spike: true, savedAt: stamp });
for (const [name, body] of Object.entries({
  standard: { properties: { fields_config: config } },
  base64url: { properties: { fields_config: 'OCR1_' + Buffer.from(config).toString('base64url') } },
  uppercase: { PROPERTIES: { FIELDS_CONFIG: config } },
  serialized: { properties: JSON.stringify({ fieldsConfig: config }) },
  array: { properties: { fields_config: [config] } },
})) {
  test(name, () => {
    const result = inspectSpike(body);
    assert.equal(result.meta.valid, true);
    assert.equal(JSON.parse(result.received).fields_config, config);
    assert.equal(JSON.stringify(result.meta).includes(stamp), false);
  });
}
test('Missing, empty and malformed properties never indicate a valid marker', () => {
  for (const properties of [undefined, {}, { fields_config: '' }, { fields_config: 'secret' }]) {
    const result = inspectSpike({ properties, auth: { access_token: 'secret' } });
    assert.equal(result.meta.valid, false);
    assert.equal(result.received, '');
    assert.equal(JSON.stringify(result).includes('secret'), false);
  }
});

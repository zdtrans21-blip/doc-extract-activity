const test = require('node:test');
const assert = require('node:assert/strict');
const { coerce } = require('../services/coerce');
const convert = (type, v) => coerce(v, { type });
test('numbers and money', () => {
  for (const x of ['1 234 567,89', '1234567.89', '1.234.567,89', '1,234,567.89']) {
    assert.equal(convert('double', x), 1234567.89);
    assert.equal(convert('money', x), '1234567.89|RUB');
  }
  for (const x of ['945', '945,00']) assert.equal(convert('int', x), 945);
  assert.throws(() => convert('int', '1.2'));
  assert.throws(() => convert('double', '1,23,45'));
});
test('calendar dates', () => {
  assert.equal(convert('date', '29.02.2024'), '2024-02-29');
  assert.equal(convert('datetime', '2025-12-24 18:00'), '2025-12-24T18:00:00+03:00');
  assert.throws(() => convert('date', '31.02.2026'), /invalid_date/);
});
test('list options, booleans and arrays', () => {
  const list = { type: 'select', choices: [{ id: 4, name: 'Проверено' }] };
  assert.equal(coerce('проверено', list), 4);
  assert.equal(coerce('проверена', list), 4);
  assert.throws(() => coerce('Нет', list), /list_value_not_found/);
  assert.deepEqual(coerce([true, 'нет'], { type: 'bool', multiple: true }), ['Y', 'N']);
  assert.equal(convert('string', '  А   Б '), 'А Б');
});

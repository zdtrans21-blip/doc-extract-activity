'use strict';
function fail(reason) {
  throw new Error(reason);
}
const empty = (v) =>
  v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.every(empty));
function number(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  let s = String(v).trim().replace(/\s/g, '');
  if (!/^[+-]?\d+(?:[.,]\d+)*$/.test(s)) fail('invalid_format');
  const sign = s.startsWith('-') ? -1 : 1;
  s = s.replace(/^[+-]/, '');
  const match = s.match(/([.,])(\d{1,2})$/);
  const whole = match ? s.slice(0, -match[0].length) : s;
  if (!/^\d+$/.test(whole)) {
    if (!/^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/.test(whole) || (match && whole.includes(match[1])))
      fail('invalid_format');
  }
  const n = Number(whole.replace(/[.,]/g, '') + '.' + (match?.[2] || 0)) * sign;
  if (!Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER) fail('invalid_format');
  return n;
}
function date(v, withTime, offset) {
  const m = String(v)
    .trim()
    .replace(/^(\d\d)\.(\d\d)\.(\d{4})/, '$3-$2-$1')
    .match(/^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)?)?$/);
  if (!m) fail('invalid_date');
  const [, year, month, day, h = '00', min = '00', sec = '00', tz = offset] = m;
  const ymd = year + '-' + month + '-' + day;
  const iso = ymd + 'T' + h + ':' + min + ':' + sec + tz;
  if (
    !Number.isFinite(Date.parse(iso)) ||
    new Date(ymd + 'T00:00:00Z').toISOString().slice(0, 10) !== ymd ||
    +h > 23
  )
    fail('invalid_date');
  return withTime ? iso : ymd;
}
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next.push(Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1])));
    row = next;
  }
  return row[b.length];
}
function select(value, choices) {
  const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
  const s = norm(value);
  const exact = choices.filter((x) => norm(x.name) === s);
  if (exact.length === 1) return exact[0].id;
  if (!exact.length && s.length >= 7 && s.length <= 150) {
    const near = choices.filter((x) => {
      const t = norm(x.name);
      return (
        t.length <= 150 &&
        s.replace(/\D/g, '') === t.replace(/\D/g, '') &&
        distance(s, t) / Math.max(s.length, t.length) <= 0.15
      );
    });
    if (near.length === 1) return near[0].id;
  }
  fail('list_value_not_found');
}
function coerce(value, meta, ctx = {}) {
  if (empty(value)) fail('not_found');
  if (meta.multiple) {
    const values = Array.isArray(value) ? value : [value];
    return values.map((v) => coerce(v, { ...meta, multiple: false }, ctx));
  }
  if (typeof value === 'object') fail('invalid_format');
  const s = String(value).trim().replace(/\s+/g, ' ');
  switch (meta.type) {
    case 'string':
    case 'text':
      return s;
    case 'double':
      return number(value);
    case 'int': {
      const n = number(value);
      if (!Number.isSafeInteger(n)) fail('invalid_format');
      return n;
    }
    case 'money': {
      const cents = Math.round(number(value) * 100);
      if (!Number.isSafeInteger(cents)) fail('invalid_format');
      return (cents / 100).toFixed(2) + '|' + (ctx.currency || 'RUB');
    }
    case 'datetime':
    case 'date':
      return date(s, meta.type === 'datetime', ctx.offset || '+03:00');
    case 'bool':
      if (/^(1|true|y|да)$/i.test(s)) return 'Y';
      if (/^(0|false|n|нет)$/i.test(s)) return 'N';
      fail('invalid_format');
      break;
    case 'select':
      return select(s, meta.choices);
    case 'user':
      if (/^[1-9]\d*$/.test(s) && Number.isSafeInteger(+s)) return +s;
      fail('invalid_format');
      break;
    default:
      fail('type_mismatch');
  }
}
module.exports = { coerce, empty, number };

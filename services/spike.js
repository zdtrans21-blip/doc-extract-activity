function decodeJson(value) {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function inspectSpike(body) {
  const bag = Object.keys(body).find((k) => /^properties$/i.test(k));
  const raw = bag && body[bag];
  const decoded = decodeJson(raw);
  const props = decoded && typeof decoded === 'object' ? decoded : {};
  const field = Object.keys(props).find((k) => /^fields_?config$/i.test(k));
  let value = field && props[field];
  if (Array.isArray(value) && value.length === 1) value = value[0];
  const encoded = typeof value === 'string' && /^OCR1_[A-Za-z0-9_-]+$/.test(value);
  const data = decodeJson(encoded ? Buffer.from(value.slice(5), 'base64url').toString('utf8') : value);
  const stamp = data?.savedAt;
  const valid =
    (data?.spike === true || data?.spike === 'true') &&
    typeof stamp === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(stamp);
  const hasConfig = value != null && value !== '';
  return {
    meta: {
      bag,
      format: Array.isArray(raw) ? 'array' : typeof raw,
      count: Object.keys(props).length,
      field,
      hasConfig,
      encoded,
      valid,
    },
    received: valid
      ? JSON.stringify({ fields_config: JSON.stringify({ version: 1, spike: true, savedAt: stamp }) })
      : '',
    message: valid
      ? 'placement_spike: метка получена ' + stamp
      : hasConfig
        ? 'placement_spike: неверный формат метки'
        : 'placement_spike: fields_config отсутствует или пуст',
  };
}

module.exports = { inspectSpike };

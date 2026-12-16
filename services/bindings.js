'use strict';

// Row descriptions are encoded for storage. The separate BP property keeps
// expressions visible to Bitrix while the rest of the configuration stays intact.
const BP_EXPR = /\{=[^{}\r\n:]+:[^{}\r\n]+\}/g;
function packBindings(fields, nonce) {
  const refs = [
    ...new Set(
      fields.flatMap((row) =>
        [row.label, row.prompt].flatMap((text) => String(text || '').match(BP_EXPR) || []),
      ),
    ),
  ];
  if (!refs.length) return { config: { version: 1, fields }, values: '' };
  const separator = 'OCR_REF_' + nonce + '_';
  return {
    config: { version: 1, fields, bindings: { refs, separator } },
    values: separator + refs.join(separator) + separator,
  };
}
function resolveBindings(config, values) {
  if (!config?.bindings) return config;
  const { refs, separator } = config.bindings;
  if (
    !Array.isArray(refs) ||
    !/^OCR_REF_[a-f0-9-]{16,48}_$/.test(separator) ||
    typeof values !== 'string' ||
    !values.startsWith(separator) ||
    !values.endsWith(separator)
  )
    throw Error('missing bindings');
  const parts = values.split(separator).slice(1, -1);
  if (parts.length !== refs.length || parts.some((x) => x.match(BP_EXPR))) throw Error('invalid bindings');
  const lookup = new Map(refs.map((ref, index) => [ref, parts[index]]));
  const replace = (text) =>
    typeof text !== 'string'
      ? text
      : text.replace(BP_EXPR, (ref) => {
          if (!lookup.has(ref)) throw Error('unknown binding');
          return lookup.get(ref);
        });
  return {
    ...config,
    fields: config.fields.map((row) => ({ ...row, label: replace(row.label), prompt: replace(row.prompt) })),
  };
}
if (typeof module !== 'undefined') module.exports = { packBindings, resolveBindings };

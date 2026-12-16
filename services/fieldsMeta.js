'use strict';
function key(s) {
  return String(s).replace(/_/g, '').toLowerCase();
}
function yes(v) {
  return [true, 'Y', 1, '1', 'true'].includes(v);
}
function types(type) {
  return ['text', 'string'].includes(type) ? ['string', 'text'] : [type];
}
function metaMap(fields) {
  const map = new Map();
  for (const [code, f] of Object.entries(fields)) {
    const raw = String(f.type || f.Type || '').toLowerCase();
    const type =
      { integer: 'int', boolean: 'bool', enumeration: 'select', employee: 'user', float: 'double' }[raw] ||
      raw;
    let items = f.items || f.options || f.Options || [];
    if (!Array.isArray(items)) items = Object.entries(items).map(([id, value]) => ({ id, value }));
    const choices = items
      .map((x) => ({ id: x.ID ?? x.id, name: String(x.VALUE ?? x.value ?? x.NAME ?? x.name ?? '') }))
      .filter((x) => x.id != null && x.name);
    const readonly =
      yes(f.isReadOnly) ||
      yes(f.isImmutable) ||
      yes(f.isDynamicTypeBasedReadonly) ||
      ['N', false].includes(f.Editable) ||
      /^(id|entitytypeid|createdby|createdtime|updatedtime|updatedby|movedby|movedtime|lastactivitytime|lastactivityby)$/i.test(
        key(code),
      );
    map.set(key(code), {
      code,
      name: f.title || f.Name || code,
      type,
      choices,
      readonly,
      multiple: yes(f.isMultiple ?? f.Multiple),
    });
  }
  return map;
}
function validate(row, meta) {
  if (!meta) return 'target_not_found';
  if (meta.readonly) return 'target_readonly';
  if (!types(meta.type).includes(row.type)) return 'type_mismatch';
  if (meta.type === 'select' && !meta.choices.length) return 'list_value_not_found';
}
if (typeof module !== 'undefined') module.exports = { metaMap, validate, key, types };

'use strict';

const ALLOWED_TYPES = [
  'string',
  'text',
  'int',
  'double',
  'money',
  'bool',
  'date',
  'datetime',
  'select',
  'user',
];
const MAX_FIELDS = 100;

/** Канонический ключ кода поля для сравнения: UF_CRM_189_NUMBER и ufCrm189Number дают одно и то же. */
function codeKey(code) {
  return String(code || '')
    .replace(/_/g, '')
    .toLowerCase();
}

function isTrue(v) {
  return v === true || v === 1 || v === 'Y' || v === 'y' || v === 'true' || v === '1';
}

/**
 * Строгая валидация fields_config. Любая структурная ошибка фатальна:
 * конфигурация правится в окне настроек, а ручная правка в дизайнере должна давать понятный текст.
 * @returns {{ok:true, config:{version:number, fields:Array}} | {ok:false, error:string}}
 */
function parseFieldsConfig(raw) {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return {
      ok: false,
      error: 'Список полей (fields_config) пуст. Откройте окно настроек действия и добавьте поля.',
    };
  }
  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return { ok: false, error: `fields_config — невалидный JSON: ${e.message}` };
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'fields_config должен быть JSON-объектом вида {"version":1,"fields":[...]}' };
  }
  if (data.version !== 1) {
    return {
      ok: false,
      error: `Неизвестная версия fields_config: ${JSON.stringify(data.version)}. Поддерживается version: 1`,
    };
  }
  if (!Array.isArray(data.fields)) {
    return { ok: false, error: 'В fields_config нет массива fields' };
  }
  if (data.fields.length === 0) {
    return { ok: false, error: 'В fields_config нет ни одного поля' };
  }
  if (data.fields.length > MAX_FIELDS) {
    return { ok: false, error: `Слишком много полей: ${data.fields.length}, максимум ${MAX_FIELDS}` };
  }

  const problems = [];
  const seen = new Map();
  const fields = data.fields.map((f, i) => {
    const n = i + 1;
    if (!f || typeof f !== 'object' || Array.isArray(f)) {
      problems.push(`строка ${n}: ожидается объект`);
      return null;
    }
    const target = typeof f.target === 'string' ? f.target.trim() : '';
    const prompt = typeof f.prompt === 'string' ? f.prompt.trim() : '';
    const type = typeof f.type === 'string' ? f.type.trim().toLowerCase() : '';
    const label = typeof f.label === 'string' ? f.label.trim() : '';
    if (!target) problems.push(`строка ${n}: не выбрано поле назначения (target)`);
    if (!prompt) problems.push(`строка ${n}: пустое описание «что искать» (prompt)`);
    if (!ALLOWED_TYPES.includes(type))
      problems.push(
        `строка ${n}: недопустимый тип ${JSON.stringify(f.type)}; допустимо: ${ALLOWED_TYPES.join(', ')}`,
      );
    if (target) {
      const key = codeKey(target);
      if (seen.has(key))
        problems.push(`строки ${seen.get(key)} и ${n}: одно и то же поле назначения ${target}`);
      else seen.set(key, n);
    }
    return { index: n, label: label || target, prompt, target, type, required: isTrue(f.required) };
  });

  if (problems.length) {
    return { ok: false, error: `Ошибки в fields_config: ${problems.join('; ')}` };
  }
  return { ok: true, config: { version: 1, fields } };
}

module.exports = { parseFieldsConfig, codeKey, ALLOWED_TYPES, MAX_FIELDS, isTrue };

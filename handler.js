'use strict';
const crypto = require('node:crypto');
const { client, PublicError, withTimeout } = require('./services/bitrix');
const { ruleKeys } = require('./services/native');
const { parseDocumentId, entityTypeIdFromDocumentType } = require('./services/documentId');
const { parseFieldsConfig } = require('./services/configSchema');
const { metaMap, key, validate } = require('./services/fieldsMeta');
const { empty, coerce } = require('./services/coerce');
const loader = require('./services/documentLoader');
const extract = require('./services/llm');
const { report, reject, failure } = require('./services/report');
const { resolveBindings } = require('./services/bindings');

function decode(value) {
  if (typeof value === 'string' && value.startsWith('OCR1_'))
    return Buffer.from(value.slice(5), 'base64url').toString('utf8');
  return value;
}
function config(raw, values) {
  let input = decode(raw);
  if (typeof input === 'string') {
    try {
      input = JSON.parse(input);
    } catch {
      throw new PublicError('Некорректный JSON fields_config');
    }
  }
  try {
    input = resolveBindings(input, values);
  } catch {
    throw new PublicError(
      'Не удалось подставить значения БП. Проверьте выражения и сохраните действие повторно.',
    );
  }
  const parsed = parseFieldsConfig(input);
  if (!parsed.ok)
    throw new PublicError(
      parsed.error.startsWith('fields_config —') ? 'Некорректный JSON fields_config' : parsed.error,
    );
  return parsed.config.fields;
}
function nativeRows(text, meta) {
  const fields = String(text || '')
    .split(/\r?\n/)
    .filter((s) => s.trim())
    .map((line, i) => {
      const pos = line.indexOf('|');
      if (pos < 1) throw new PublicError('Строка ' + (i + 1) + ' — укажите код поля | что искать');
      const raw = line.slice(0, pos).trim();
      const target = raw.replace(/^!/, '').trim();
      const field = meta.get(key(target));
      return {
        target,
        label: field?.name || target,
        type: field?.type || 'string',
        prompt: line.slice(pos + 1).trim(),
        required: raw.startsWith('!'),
      };
    });
  return config({ version: 1, fields });
}
function prepare(rows, meta) {
  for (const row of rows) {
    row.meta = meta.get(key(row.target));
    const reason = validate(row, row.meta);
    if (reason) reject(row, reason);
  }
  return rows.filter((row) => !row.reason);
}
function evaluate(rows, answers, item, p) {
  const threshold = Number(p.min_confidence === '' || p.min_confidence == null ? 0.5 : p.min_confidence);
  if (!(threshold >= 0 && threshold <= 1)) throw new PublicError('min_confidence должен быть от 0 до 1');
  for (const row of rows) {
    const answer = answers.find((a) => a.index === row.index) || {};
    const current = item[row.meta.code];
    const confidence = typeof answer.confidence === 'number' ? answer.confidence : null;
    Object.assign(row, {
      confidence,
      value: answer.value ?? null,
      evidence: String(answer.evidence || '').slice(0, 350),
      note: String(answer.note || '').slice(0, 250),
      page: Number(answer.page) || null,
      file: Number(answer.file) || 1,
    });
    if (p.overwrite_policy !== 'overwrite' && !empty(current)) {
      reject(row, 'skipped_not_empty');
      continue;
    }
    if (empty(row.value) || answer.reason) {
      const why = ['ambiguous', 'unreadable'].includes(answer.reason) ? answer.reason : 'not_found';
      reject(row, row.required ? 'required_missing' : why, row.required ? why : '');
      continue;
    }
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1 || confidence < threshold) {
      reject(row, 'low_confidence');
      continue;
    }
    try {
      const currency = String([].concat(current || '')[0]).split('|')[1] || item.currencyId || 'RUB';
      row.value = coerce(row.value, row.meta, { currency, offset: process.env.PORTAL_OFFSET || '+03:00' });
      row.status = p.write_mode === 'dry_run' ? 'dry_run' : 'ready';
    } catch (e) {
      reject(
        row,
        e.message,
        e.message === 'list_value_not_found' ? row.meta.choices.map((v) => v.name).join(', ') : '',
      );
    }
  }
}
async function write(api, ids, rows, p) {
  let ready = rows.filter((r) => r.status === 'ready');
  if (!ready.length) return;
  if (p.overwrite_policy !== 'overwrite') {
    const fresh = (await api.call('crm.item.get', ids)).item;
    for (const r of ready) if (!empty(fresh[r.meta.code])) reject(r, 'skipped_not_empty');
    ready = ready.filter((r) => r.status === 'ready');
  }
  if (!ready.length) return;
  async function save(group) {
    const fields = Object.fromEntries(group.map((r) => [r.meta.code, r.value]));
    const reply = await api.call('crm.item.update', { ...ids, fields });
    if (!reply?.item?.id) throw new PublicError('Битрикс24 не подтвердил обновление');
    for (const r of group) r.status = 'written';
  }
  try {
    await save(ready);
  } catch (error) {
    if (ready.length === 1) {
      reject(ready[0], 'write_failed', error.message);
      return;
    }
    for (const r of ready) {
      try {
        await save([r]);
      } catch (e) {
        reject(r, 'write_failed', e.message);
      }
    }
  }
}
async function comment(api, ids, result, event) {
  const tag = '[OCR-' + crypto.createHash('sha256').update(event).digest('hex').slice(0, 20) + ']';
  const ref = { ENTITY_TYPE: 'dynamic_' + ids.entityTypeId, ENTITY_ID: ids.id };
  try {
    const recent = await api.call('crm.timeline.comment.list', { filter: ref, order: { ID: 'DESC' } });
    if (!recent.some((x) => String(x.COMMENT).includes(tag)))
      await api.call(
        'crm.timeline.comment.add',
        { fields: { ...ref, COMMENT: tag + '\n' + result.report } },
        0,
      );
  } catch {
    result.report += '\n⚠️ Не удалось проверить или добавить комментарий.';
  }
}
function properties(body) {
  const props = body.properties ?? body.PROPERTIES;
  const bag = typeof props === 'string' ? JSON.parse(props) : props;
  return Object.fromEntries(Object.entries(bag || {}).map(([k, v]) => [k.toLowerCase(), v]));
}
async function run(body, api, recognize = extract, load = loader.load, p = properties(body)) {
  const start = Date.now();
  const parsed = parseDocumentId(body.document_id);
  const dynamic = parsed.entityTypeId || entityTypeIdFromDocumentType(body.document_type);
  if (!dynamic) throw new PublicError('Нужен документ смарт-процесса DYNAMIC');
  const ids = { entityTypeId: Number(p.entity_type_id || dynamic), id: Number(p.item_id || parsed.itemId) };
  if (!Object.values(ids).every((n) => Number.isSafeInteger(n) && n > 0) || ids.entityTypeId < 128)
    throw new PublicError('Некорректный ID смарт-процесса или элемента');
  if (p.write_mode && !['write', 'dry_run'].includes(p.write_mode))
    throw new PublicError('Неизвестный режим записи');
  if (p.overwrite_policy && !['overwrite', 'fill_empty'].includes(p.overwrite_policy))
    throw new PublicError('Неизвестный режим перезаписи');
  const dry = p.write_mode === 'dry_run';
  const meta = metaMap((await api.call('crm.item.fields', { entityTypeId: ids.entityTypeId })).fields);
  const rows =
    body.code === 'doc_extract_native'
      ? nativeRows(ruleKeys.map((key) => p[key]).join('\n'), meta)
      : config(p.fields_config, p.bp_values);
  const valid = prepare(rows, meta);
  if (!valid.length) return report(rows, dry);
  const item = (await api.call('crm.item.get', ids)).item;
  if (!item) throw new PublicError('Нет доступа к элементу');
  const files = await loader.sources(api, p, meta, item);
  let pages;
  try {
    pages = await load(files, p);
  } catch (e) {
    throw e instanceof PublicError
      ? e
      : new PublicError('Не удалось открыть документ или PDF защищён паролем');
  }
  const loaded = Date.now();
  const answers = await recognize(p, valid, pages);
  const recognized = Date.now();
  evaluate(valid, answers, item, p);
  if (!dry) await write(api, ids, rows, p);
  const result = report(rows, dry);
  if (!dry && p.write_comment === 'Y') await comment(api, ids, result, body.event_token);
  console.log(
    '[ocr] load=%dms llm=%dms write=%dms',
    loaded - start,
    recognized - loaded,
    Date.now() - recognized,
  );
  return result;
}
async function handle(body) {
  const api = client(body.auth);
  if (!body.event_token) throw new PublicError('Нет event_token');
  let result;
  try {
    const p = properties(body);
    const minutes = Number(String(p.timeout_minutes ?? '').trim() || 5);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60)
      throw new PublicError('Время ожидания OCR должно быть целым числом от 1 до 60 минут');
    // Keep event.send outside the cancelled request context.
    result = await withTimeout(minutes, () => run(body, api, extract, loader.load, p));
  } catch (e) {
    result = failure(e instanceof PublicError ? e.message : 'Ошибка обработки документа или параметров');
  }
  await api.call('bizproc.event.send', {
    event_token: body.event_token,
    return_values: result,
    log_message:
      'OCR: ' +
      result.status +
      ' · успешно ' +
      result.fields_ok +
      ' · ошибок ' +
      result.fields_failed +
      (result.error_message ? ' · ' + result.error_message : ''),
  });
  console.log('[ocr] event.send OK status=%s', result.status);
}
module.exports = { handle, run, prepare, evaluate, config, nativeRows };

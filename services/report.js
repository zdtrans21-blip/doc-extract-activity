const messages = {
  not_found: 'Значение не найдено',
  unreadable: 'Не удалось прочитать',
  ambiguous: 'Несколько вариантов',
  low_confidence: 'Уверенность ниже порога',
  invalid_format: 'Неверный формат',
  invalid_date: 'Неверная дата',
  list_value_not_found: 'Нет однозначного совпадения в списке',
  type_mismatch: 'Тип поля изменился',
  target_not_found: 'Поле не найдено',
  target_readonly: 'Поле недоступно для записи',
  skipped_not_empty: 'Значение уже заполнено',
  write_failed: 'Ошибка записи',
  required_missing: 'Обязательное значение отсутствует',
};
function reject(row, reason, detail = '') {
  row.status =
    reason === 'skipped_not_empty'
      ? 'skipped'
      : ['not_found', 'unreadable', 'ambiguous', 'low_confidence', 'required_missing'].includes(reason)
        ? 'warning'
        : 'error';
  row.reason = reason;
  row.detail = detail;
}
function report(rows, dry = false) {
  const results = rows.map(
    ({
      index,
      label,
      target,
      type,
      value = null,
      confidence = null,
      status,
      reason = null,
      evidence = '',
      page = null,
      file = null,
      detail = '',
      note = '',
    }) => ({
      index,
      label,
      target,
      type,
      value,
      confidence,
      status,
      reason,
      evidence,
      page,
      file,
      detail,
      note,
    }),
  );
  const good = results.filter((x) => ['written', 'dry_run'].includes(x.status));
  const skipped = results.filter((x) => x.status === 'skipped').length;
  const failed = results.length - good.length - skipped;
  const status = !good.length ? 'failed' : failed || skipped ? 'partial' : 'success';
  const errors = [],
    lines = dry ? ['Проверка без записи (dry_run)'] : [];
  for (const r of results) {
    const icon = { written: '✅', dry_run: '🔎', warning: '⚠️', error: '❌', skipped: '⏭️' }[r.status];
    const reason = r.reason
      ? [r.reason, messages[r.reason], r.detail].filter(Boolean).join(' — ')
      : dry
        ? 'проверено'
        : 'записано';
    if (r.reason) errors.push(r.label + ' (' + r.target + '): ' + reason);
    lines.push(
      [
        icon,
        r.label + ' (' + r.target + ')',
        Array.isArray(r.value) ? r.value.join(', ') : (r.value ?? '—'),
        r.confidence == null ? '' : Math.round(r.confidence * 100) + '%',
        reason,
        r.file ? 'файл ' + r.file : '',
        r.page ? 'стр. ' + r.page : '',
        r.evidence ? '«' + r.evidence + '»' : '',
        r.note,
      ]
        .filter((x) => x !== '' && x != null)
        .join(' · '),
    );
  }
  return {
    status,
    fields_ok: good.length,
    fields_failed: failed,
    fields_skipped: skipped,
    report: lines.join('\n'),
    errors: errors.join('\n'),
    results_json: JSON.stringify(results),
    written_fields: rows
      .filter((x) => x.status === 'written')
      .map((x) => x.meta.code)
      .join(','),
    error_message: '',
  };
}
function failure(message) {
  return { ...report([]), status: 'error', report: '❌ ' + message, error_message: message, errors: message };
}
module.exports = { report, reject, failure };

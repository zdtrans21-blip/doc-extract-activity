'use strict';
const el = (id) => document.getElementById(id);
const initial = JSON.parse(el('initial').textContent);
const supported = ['string', 'text', 'int', 'double', 'select', 'bool', 'date', 'datetime', 'money', 'user'];
const controls = Array.from(document.querySelectorAll('form input[id],form select[id],form textarea[id]'));
const rows = el('rows');
let meta,
  targets,
  ready = false,
  sourceMissing = false;
function feedback(text, success = false) {
  el('feedback').classList.toggle('success', success);
  el('feedback').textContent = text;
}
function encode(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  return (
    'OCR1_' +
    btoa(Array.from(bytes, (c) => String.fromCharCode(c)).join(''))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replaceAll('=', '')
  );
}
function decode(value) {
  if (typeof value !== 'string') return value;
  if (value.startsWith('OCR1_'))
    value = new TextDecoder().decode(
      Uint8Array.from(atob(value.slice(5).replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)),
    );
  return JSON.parse(value);
}
function caption(f) {
  return f.name + ' — ' + f.type + (f.multiple ? ' []' : '') + ' · ' + f.code;
}
function populate(select, options, code = '', search = '') {
  const original = meta.get(key(code));
  select.replaceChildren(new Option('Выберите поле', ''));
  const q = key(search.trim());
  for (const f of options) {
    if (!q || key(caption(f)).includes(q) || f === original) select.add(new Option(caption(f), f.code));
  }
  if (code && (!original || !options.includes(original)))
    select.add(new Option('Поле не найдено: ' + code, code));
  select.value = original && options.includes(original) ? original.code : code;
}
function rowData(node) {
  const get = (name) => node.querySelector('.' + name);
  return {
    target: get('target').value,
    type: get('type').value,
    label: get('label').value.trim(),
    required: get('required').checked,
    prompt: get('prompt').value.trim(),
  };
}
function validateRows() {
  const all = Array.from(rows.children);
  const data = all.map(rowData);
  let ok = true;
  all.forEach((node, i) => {
    const r = data[i];
    const problems = [];
    node.querySelector('.num').textContent = 'Поле ' + (i + 1);
    node.querySelector('[data-op="up"]').disabled = i === 0;
    node.querySelector('[data-op="down"]').disabled = i === all.length - 1;
    if (!r.target) problems.push('Выберите поле');
    else if (!targets.includes(meta.get(key(r.target))))
      problems.push('Поле не найдено или закрыто для записи');
    else if (data.some((a, j) => j !== i && key(a.target) === key(r.target)))
      problems.push('Поле выбрано дважды');
    if (!r.prompt) problems.push('Опишите, что искать');
    node.querySelector('.warning').textContent = problems.join('. ');
    if (problems.length) ok = false;
  });
  el('count').textContent = data.length;
  el('add').disabled = !ready || data.length >= 100;
  const src = el('source_file_field').value;
  sourceMissing = !!src && meta.get(key(src))?.type !== 'file';
  const link = el('source_file_url').value.trim();
  const issue = sourceMissing
    ? 'Поле файла больше не доступно'
    : !src && !link
      ? 'Выберите файл или укажите ссылку'
      : !data.length
        ? 'Добавьте поле'
        : !ok
          ? 'Исправьте отмеченные строки'
          : '';
  feedback(issue);
  return !issue;
}
function addRow(row = {}) {
  const node = el('row').content.firstElementChild.cloneNode(true);
  const get = (name) => node.querySelector('.' + name);
  get('label').value = row.label || '';
  get('required').checked = !!row.required;
  get('prompt').value = row.prompt || '';
  const target = get('target');
  populate(target, targets, row.target);
  function updateType(saved) {
    const field = meta.get(key(target.value));
    const allowed = field ? types(field.type) : [];
    get('type').replaceChildren(...allowed.map((t) => new Option(t, t)));
    if (allowed.includes(saved)) get('type').value = saved;
    get('options').textContent = field?.choices.map((x) => x.id + '=' + x.name).join(' · ') || '';
  }
  updateType(row.type);
  target.onchange = () => {
    updateType();
    validateRows();
  };
  get('filter').oninput = (e) => populate(target, targets, target.value, e.target.value);
  node.onclick = (e) => {
    const op = e.target.dataset.op;
    if (!op) return;
    if (op === 'remove') node.remove();
    if (op === 'up' && node.previousElementSibling) rows.insertBefore(node, node.previousElementSibling);
    if (op === 'down' && node.nextElementSibling) rows.insertBefore(node.nextElementSibling, node);
    validateRows();
  };
  rows.append(node);
  insertButtons(node, BX24.placement.info().options);
}
function showProvider() {
  const giga = el('llm_provider').value === 'gigachat';
  el('giga-settings').style.display = giga ? '' : 'none';
  el('openai-settings').style.display = giga ? 'none' : '';
  el('llm_api_url').disabled = giga;
}
el('llm_provider').onchange = showProvider;
function init() {
  const opts = BX24.placement.info().options;
  if (!opts?.document_type?.[2]?.startsWith('DYNAMIC_') || !opts.properties?.fields_config)
    throw Error('Откройте действие из дизайнера смарт-процесса.');
  const doc = metaMap(opts.document_fields || initial.documentFields || {});
  meta = initial.fields ? metaMap(initial.fields) : doc;
  for (const [k, v] of meta) {
    const other = doc.get(k);
    if (other) {
      v.name = other.name || v.name;
      if (!v.choices.length) v.choices = other.choices;
    }
  }
  const fields = Array.from(meta.values()).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  targets = fields.filter((f) => !f.readonly && supported.includes(f.type));
  const values = opts.current_values || {};
  populate(
    el('source_file_field'),
    fields.filter((f) => f.type === 'file'),
    values.source_file_field || '',
  );
  for (const c of controls) {
    if (c.id !== 'source_file_field' && values[c.id] != null && values[c.id] !== '') c.value = values[c.id];
  }
  showProvider();
  const saved = values.fields_config ? decode(values.fields_config) : { version: 1, fields: [{}] };
  if (saved.version !== 1 || !Array.isArray(saved.fields))
    throw Error('Не удалось восстановить правила. Исходная конфигурация сохранена.');
  insertButtons(el('form'), opts);
  saved.fields.forEach(addRow);
  el('context').textContent =
    opts.document_type[2] +
    ' · доступно полей: ' +
    targets.length +
    (initial.fields ? '' : ' · по данным дизайнера');
  ready = true;
  el('save').disabled = el('bottom').disabled = false;
  validateRows();
}
el('add').disabled = true;
el('add').onclick = () => {
  addRow();
  validateRows();
  rows.lastElementChild.querySelector('.prompt').focus();
};
el('form').oninput = () => {
  if (ready) validateRows();
};
el('form').onsubmit = (e) => {
  e.preventDefault();
  if (!ready || !validateRows()) return el('feedback').scrollIntoView();
  const payload = Object.fromEntries(controls.map((c) => [c.id, c.value.trim()]));
  try {
    const packed = packBindings(Array.from(rows.children, rowData), crypto.randomUUID());
    payload.fields_config = encode(packed.config);
    payload.bp_values = packed.values;
    feedback(
      'Настройки переданы. Сохраните действие кнопкой «Сохранить (Ctrl+Enter)», затем сохраните шаблон БП.',
      true,
    );
    BX24.placement.call('setPropertyValue', payload, (r) => {
      if (r === false || r?.error) feedback('Битрикс24 отклонил настройки. Проверьте параметры.');
    });
  } catch {
    feedback('Не удалось передать настройки в Битрикс24. Откройте окно повторно.');
  }
  el('feedback').scrollIntoView();
};
if (window.BX24) {
  BX24.init(() => {
    try {
      init();
    } catch {
      feedback(
        'Не удалось прочитать поля или старые правила. Проверьте настройки действия в смарт-процессе.',
      );
    }
    let last = 0;
    new ResizeObserver(() => {
      const height = Math.ceil(el('form').getBoundingClientRect().height) + 10;
      if (last !== height) {
        last = height;
        BX24.resizeWindow(document.documentElement.clientWidth, height);
      }
    }).observe(el('form'));
  });
} else feedback('Не удалось загрузить SDK Битрикс24.');

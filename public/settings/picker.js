'use strict';
function bpChoices(opts) {
  const groups = [];
  function group(title, source, prefix) {
    const items = [];
    for (const [id, entry] of Object.entries(source || {})) {
      if (!entry) continue;
      const code = Array.isArray(source) ? entry.Id || entry.ID || entry.id || entry.code || entry.Code : id;
      if (!code) continue;
      const name =
        typeof entry === 'string'
          ? entry
          : entry.Name || entry.NAME || entry.name || entry.Title || entry.title || code;
      const type = entry.Type || entry.TYPE || entry.type || '';
      const expression = '{=' + prefix + ':' + code + '}';
      items.push({ code, name, type, expression, document: prefix === 'Document' });
    }
    if (items.length) groups.push({ title, items });
  }
  const template = opts.template || {};
  group('Поля документа', opts.document_fields, 'Document');
  for (const [id, title, prefix] of [
    ['parameters', 'Параметры шаблона', 'Template'],
    ['variables', 'Переменные', 'Variable'],
    ['constants', 'Константы', 'Constant'],
    ['global_constants', 'Глобальные константы', 'GlobalConst'],
    ['global_variables', 'Глобальные переменные', 'GlobalVar'],
  ])
    group(title, template[id], prefix);
  for (const [id, activity] of Object.entries(template.return_activities || {})) {
    const code = activity.Name || activity.NAME || activity.name || id;
    if (code === opts.activity_name) continue;
    const fields =
      activity.Properties ||
      activity.properties ||
      activity.PROPERTIES ||
      activity.ReturnProperties ||
      activity.return_properties ||
      activity.RETURN_PROPERTIES ||
      activity.Fields ||
      activity.fields;
    const name = activity.Title || activity.title || activity.TITLE || code;
    group('Результаты действий · ' + name, fields || activity, code);
  }
  return groups;
}
function insertButtons(container, opts) {
  for (const input of container.querySelectorAll(
    'input:not([type=checkbox]):not([type=search]),textarea,select.target,#source_file_field',
  )) {
    if (input.closest('.insertion')) continue;
    if (input.type === 'number' || input.type === 'url') {
      input.dataset.kind = input.type;
      input.type = 'text';
    }
    const label = input.closest('label').firstChild.textContent.trim();
    const wrap = document.createElement('span');
    wrap.className = 'insertion';
    input.before(wrap);
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '…';
    button.title = 'Вставить значение бизнес-процесса';
    button.setAttribute('aria-label', 'Вставить значение · ' + label);
    button.onclick = (e) => {
      e.preventDefault();
      chooseValue(input, opts, label);
    };
    wrap.append(input, button);
  }
}
function chooseValue(input, opts, label) {
  const dialog = document.getElementById('picker');
  const search = dialog.querySelector('input');
  const list = dialog.querySelector('.choices');
  const source = input.id === 'source_file_field';
  const target = input.classList.contains('target');
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  const groups = target
    ? [{ title: 'Доступные поля для записи', items: targets.map((f) => ({ ...f, document: true })) }]
    : bpChoices(opts);
  dialog.querySelector('.destination').textContent = label;
  search.value = '';
  function apply(item) {
    let field = item.document ? meta.get(key(item.code)) : null;
    if ((source && field?.type === 'file') || target) {
      if (target) {
        const row = input.closest('article');
        row.querySelector('.filter').value = '';
        populate(input, targets, field.code);
      }
      input.value = field.code;
    } else {
      const dest = source ? el('source_file_url') : input;
      const expr = item.expression;
      if (source) {
        input.value = '';
        dest.value = expr;
      } else if (input.dataset.kind || input.type === 'password') dest.value = expr;
      else dest.setRangeText(expr, start, end, 'end');
      if (dest !== input) dest.dispatchEvent(new Event('input', { bubbles: true }));
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    dialog.close();
    input.focus();
  }
  function draw() {
    const q = search.value.toLowerCase().trim();
    list.replaceChildren();
    let total = 0;
    for (const group of groups) {
      const matches = group.items.filter((item) =>
        [item.name, item.code, item.type, item.expression, group.title].join(' ').toLowerCase().includes(q),
      );
      if (!matches.length) continue;
      const section = document.createElement('details');
      const head = document.createElement('summary');
      head.textContent = group.title + ' (' + matches.length + ')';
      section.append(head);
      section.open = !!q || !total;
      total += matches.length;
      if (source) matches.sort((a, b) => Number(b.type === 'file') - Number(a.type === 'file'));
      for (const item of matches) {
        const option = document.createElement('button');
        option.type = 'button';
        const code = document.createElement('small');
        code.textContent = [item.type, item.code].filter(Boolean).join(' · ');
        option.append(document.createTextNode(item.name), code);
        option.onclick = () => apply(item);
        section.append(option);
      }
      list.append(section);
    }
    if (!total) list.textContent = 'Нет доступных значений по этому запросу';
  }
  search.oninput = draw;
  search.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      list.querySelector('details[open] button')?.click();
    }
  };
  dialog.querySelector('.dismiss').onclick = () => dialog.close();
  draw();
  dialog.style.top =
    Math.max(8, Math.min(input.getBoundingClientRect().top - 50, window.innerHeight - 470)) + 'px';
  dialog.showModal();
  search.focus();
}

'use strict';
const { session } = require('./scripts/spikePlacement');
const { ruleKeys } = require('./services/native');
const native = process.argv.includes('--native');
const code = native ? 'doc_extract_native' : 'doc_extract_to_fields';
const title = { ru: 'Распознать документ и заполнить поля', en: 'Extract document fields' };
const root = process.env.APP_URL || 'https://app-26e8e4522d19.vibecode.bitrix24.tech';
const prop = (Name, Type = 'string', Default, Options) => ({
  Name,
  Type,
  Required: 'N',
  Description: Name,
  Default,
  Options,
});
const body = {
  code,
  name: title,
  description: title,
  handler: root + '/handler',
  placementHandler: root + '/settings',
  usePlacement: 'Y',
  useSubscription: 'Y',
  authUserId: 1,
  properties: {
    fields_config: prop('Правила извлечения', 'text'),
    bp_values: prop('Значения бизнес-процесса для правил', 'text'),
    source_file_field: prop('Поле с файлом'),
    source_file_url: prop('Ссылка или ID файла Диска'),
    llm_provider: prop('Подключение к модели', 'select', 'openai', {
      openai: 'OpenAI-совместимое (Bearer или Basic)',
      gigachat: 'GigaChat (OAuth 2.0)',
    }),
    llm_api_url: prop('Адрес API (OpenAI-совместимый)'),
    llm_model: prop('Модель'),
    llm_credential_key: prop('Ключ LLM'),
    llm_credential_user: prop('Пользователь Basic Auth'),
    gigachat_scope: prop('GigaChat — тип доступа', 'select', 'GIGACHAT_API_PERS', {
      GIGACHAT_API_PERS: 'PERS — физические лица',
      GIGACHAT_API_B2B: 'B2B — пакеты для бизнеса',
      GIGACHAT_API_CORP: 'CORP — оплата по факту',
    }),
    gigachat_key: prop('GigaChat — ключ авторизации (если не задан на сервере)'),
    gigachat_model: prop('GigaChat — модель', 'string', 'GigaChat-2-Pro'),
    vision: prop('Распознавание', 'select', 'auto', {
      auto: 'Автоматически',
      always: 'Всегда по изображению',
    }),
    temperature: prop('Температура', 'string', '0'),
    max_pages: prop('Лимит страниц', 'string', '20'),
    general_prompt: prop('Общее описание', 'text'),
    write_mode: prop('Режим', 'select', 'write', { write: 'Записать', dry_run: 'Проверить без записи' }),
    overwrite_policy: prop('Заполненные поля', 'select', 'fill_empty', {
      fill_empty: 'Пропустить',
      overwrite: 'Перезаписать',
    }),
    min_confidence: prop('Порог уверенности', 'string', '0.5'),
    write_comment: prop('Отчёт в таймлайне', 'select', 'N', { Y: 'Да', N: 'Нет' }),
    entity_type_id: prop('ID смарт-процесса'),
    item_id: prop('ID элемента'),
  },
  returnProperties: {
    status: prop('Статус'),
    fields_ok: prop('Успешно', 'int'),
    fields_failed: prop('Ошибок', 'int'),
    fields_skipped: prop('Пропущено', 'int'),
    report: prop('Отчёт', 'text'),
    errors: prop('Ошибки полей', 'text'),
    results_json: prop('Результаты JSON', 'text'),
    written_fields: prop('Записанные поля'),
    error_message: prop('Общая ошибка'),
  },
};
if (native) {
  body.name = {
    ru: 'Распознать документ — стандартная форма БП',
    en: 'Extract document — standard workflow form',
  };
  body.description = body.name;
  body.handler = root + '/handler/native';
  body.usePlacement = 'N';
  delete body.placementHandler;
  delete body.properties.bp_values;
  delete body.properties.fields_config;
  body.properties.source_file_field = prop('Код поля файла, например UF_CRM_54_DFS_FILES_FROM_COMMENTARY');
  body.properties.source_file_url = prop('Файл, ссылка или ID Диска из БП');
  body.properties.timeout_minutes = prop('Время ожидания OCR в минутах (1–60)', 'int', '5');
  ruleKeys.forEach((key, i) => {
    body.properties[key] = {
      ...prop('Правила ' + (i + 1) + ' · код поля | что искать', 'text'),
      Description:
        'По одному правилу на строку, до 100 суммарно. Например TITLE | Номер договора. Для обязательного поля добавьте ! перед кодом.',
    };
  });
}
const entity = process.env.BP_ENTITY_TYPE_ID || 'any';
if (entity !== 'any') {
  if (!/^\d+$/.test(entity) || Number(entity) < 128) throw Error('BP_ENTITY_TYPE_ID');
  body.documentType = ['crm', 'Bitrix\\Crm\\Integration\\BizProc\\Document\\Dynamic', 'DYNAMIC_' + entity];
}
async function install() {
  const key = process.env.VIBE_APP_KEY;
  const endpoint = 'https://vibecode.bitrix24.tech/v1';
  const me = await fetch(endpoint + '/me', { headers: { 'X-Api-Key': key }, redirect: 'error' }).then((r) =>
    r.json(),
  );
  if (me.data?.app?.id !== '446d65f8-c4cb-4478-b5fa-d7414e235e9c') throw Error();
  const token = await session();
  async function call(method, target = code) {
    const res = await fetch(endpoint + '/bizproc-activities' + (target ? '/' + target : ''), {
      method,
      headers: { 'X-Api-Key': key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: ['POST', 'PATCH'].includes(method) ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    });
    const reply = await res.json();
    console.log(method, res.status, reply.error?.code || '');
    const missing =
      method === 'PATCH' &&
      (res.status === 404 || (res.status === 422 && reply.error?.b24Code === 'ERROR_ACTIVITY_NOT_FOUND'));
    if (!reply.success && !missing) throw Error();
    return { missing, data: reply.data };
  }
  if (process.argv.includes('--remove-spike')) {
    const before = (await call('GET', '')).data;
    if (before.includes('placement_spike')) await call('DELETE', 'placement_spike');
  }
  if ((await call('PATCH')).missing) await call('POST', '');
  const list = (await call('GET', '')).data;
  if (!list.includes(code)) throw Error();
}
if (require.main === module)
  install().catch(() => {
    console.error('Не удалось завершить регистрацию. Проверьте ключ, сессию и ответ API.');
    process.exitCode = 1;
  });
module.exports = body;

const { request, PublicError, safeUrl } = require('./bitrix');
const build = require('./promptBuilder');
module.exports = async function extract(p, rows, pages) {
  const fallback = process.env.LLM_API_URL || 'https://api.openai.com/v1/chat/completions';
  const url = safeUrl(p.llm_api_url || fallback);
  const supplied = String(p.llm_credential_key || p.llm_api_key || '').trim();
  const secret = supplied || (url.href === safeUrl(fallback).href ? process.env.LLM_API_KEY : '');
  if (!secret) throw new PublicError('Укажите ключ LLM или настройте LLM_API_KEY для этого адреса');
  const temperature = Number(p.temperature || 0);
  if (!(temperature >= 0 && temperature <= 2)) throw new PublicError('Неверная температура');
  const headers = {
    Authorization:
      supplied && p.llm_credential_user
        ? 'Basic ' + Buffer.from(p.llm_credential_user + ':' + secret).toString('base64')
        : 'Bearer ' + secret,
  };
  const messages = build(p, rows, pages);
  const data = { model: p.llm_model || process.env.LLM_MODEL || 'gpt-4o', temperature, messages };
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = (await request(url, { method: 'POST', headers, data, timeout: 120000 }, 'LLM')).data;
    const text = result?.choices?.[0]?.message?.content;
    const tokens =
      result?.usage?.total_tokens ||
      Math.ceil((messages[0].content.length + pages.reduce((n, x) => n + (x.text?.length || 4000), 0)) / 4);
    console.log('[ocr] pages=%d tokens=%d', pages.length, tokens);
    try {
      const parsed = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
      if (
        Array.isArray(parsed.fields) &&
        parsed.fields.every((x) => x && Number.isInteger(x.index)) &&
        new Set(parsed.fields.map((x) => x.index)).size === parsed.fields.length
      )
        return parsed.fields;
    } catch {}
    messages.push({
      role: 'user',
      content: 'Верни строго JSON с массивом fields и целочисленными индексами без Markdown.',
    });
  }
  throw new PublicError('LLM дважды вернула некорректный JSON');
};

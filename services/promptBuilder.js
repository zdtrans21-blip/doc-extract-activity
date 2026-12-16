const rules = require('../prompts/extractRules');
module.exports = function messages(p, fields, pages) {
  const content = [];
  for (const page of pages) {
    content.push({
      type: 'text',
      text: JSON.stringify({ file: page.file, page: page.page, text: page.text }),
    });
    if (page.image)
      content.push({
        type: 'image_url',
        image_url: { url: 'data:image/png;base64,' + page.image, detail: 'high' },
      });
  }
  const spec = fields.map(({ index, label, prompt, type, meta }) => ({
    index,
    label,
    prompt,
    type,
    multiple: meta.multiple,
    options: meta.choices.map((c) => c.name),
  }));
  return [
    {
      role: 'system',
      content: rules + '\n' + JSON.stringify({ description: p.general_prompt || '', fields: spec }),
    },
    { role: 'user', content },
  ];
};

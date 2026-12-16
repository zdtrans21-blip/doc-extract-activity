'use strict';
const { PublicError } = require('./bitrix');
const { key } = require('./fieldsMeta');
const sharp = require('sharp');
sharp.cache(false);
sharp.concurrency(1);
async function sources(api, p, meta, item) {
  const list = [];
  if (p.source_file_field) {
    const field = meta.get(key(p.source_file_field));
    if (field?.type !== 'file') throw new PublicError('Поле источника не найдено или имеет другой тип');
    for (const ref of [].concat(item[field.code] || [])) {
      const url = ref?.urlMachine || ref?.url;
      if (!url) throw new PublicError('Для файла CRM нет ссылки urlMachine');
      list.push({ url, portal: true });
    }
  }
  const link = String(p.source_file_url || '').trim();
  if (link) {
    if (/^\d+$/.test(link)) {
      const file = await api.call('disk.file.get', { id: link });
      if (!file.DOWNLOAD_URL) throw new PublicError('Файл Диска недоступен');
      list.push({ url: file.DOWNLOAD_URL, portal: true });
    } else list.push({ url: link });
  }
  if (!list.length) throw new PublicError('Нет файла для распознавания');
  return list.map((ref) => () => api.download(ref.url, ref.portal));
}
async function load(files, p) {
  const pages = [];
  let size = 0;
  const limit = Number(p.max_pages || 20);
  if (!Number.isInteger(limit) || limit < 1) throw new PublicError('Неверный max_pages');
  function check(count) {
    if (pages.length + count > limit) throw new PublicError('Превышен max_pages: ' + limit);
  }
  async function image(data) {
    const png = await sharp(data, { limitInputPixels: 40000000 })
      .rotate()
      .flatten({ background: '#fff' })
      .normalise()
      .sharpen()
      .png()
      .toBuffer();
    size += png.length;
    if (size > 45 * 1024 * 1024) throw new PublicError('Файлы слишком велики, разделите документ');
    return png.toString('base64');
  }
  for (const [i, read] of files.entries()) {
    check(1);
    const bytes = await read();
    const file = i + 1;
    if (!bytes.subarray(0, 1024).includes('%PDF-')) {
      const format = (await sharp(bytes).metadata()).format;
      if (!['jpeg', 'png', 'webp', 'tiff'].includes(format))
        throw new PublicError('Ожидается PDF или изображение');
      const n = (await sharp(bytes).metadata()).pages || 1;
      check(n);
      for (let j = 0; j < n; j++)
        pages.push({
          file,
          page: j + 1,
          image: await image(n === 1 ? bytes : await sharp(bytes, { page: j }).png().toBuffer()),
        });
      continue;
    }
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = pdfjs.getDocument({
      data: new Uint8Array(bytes),
      isEvalSupported: false,
      useSystemFonts: true,
      verbosity: 0,
    });
    try {
      const pdf = await task.promise;
      if (!pdf.numPages) throw new PublicError('PDF без страниц');
      check(pdf.numPages);
      for (let j = 1; j <= pdf.numPages; j++) {
        const page = await pdf.getPage(j);
        const text = (await page.getTextContent()).items
          .map((x) => x.str || '')
          .join(' ')
          .trim();
        if (p.vision !== 'always' && text.replace(/\s/g, '').length >= 100 && !text.includes('\uFFFD')) {
          pages.push({ file, page: j, text });
        } else {
          const viewport = page.getViewport({ scale: 300 / 72 });
          if (viewport.width * viewport.height > 25000000) throw new PublicError('Слишком большой лист PDF');
          const canvas = require('@napi-rs/canvas').createCanvas(
            Math.ceil(viewport.width),
            Math.ceil(viewport.height),
          );
          try {
            await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
            pages.push({ file, page: j, image: await image(canvas.toBuffer('image/png')) });
          } finally {
            canvas.width = canvas.height = 1;
          }
        }
        page.cleanup();
      }
    } finally {
      await task.destroy();
    }
  }
  return pages;
}
module.exports = { sources, load };

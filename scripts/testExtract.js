'use strict';
const fs = require('node:fs');
const { config, prepare, evaluate } = require('../handler');
const { load } = require('../services/documentLoader');
const { metaMap } = require('../services/fieldsMeta');
const { report } = require('../services/report');
const extract = require('../services/llm');
const { PublicError } = require('../services/bitrix');
async function main() {
  const [, , file, path, metadata] = process.argv;
  if (!path)
    throw new PublicError('node --env-file=.env scripts/testExtract.js file.pdf fields.json [metadata.json]');
  const p = {
    write_mode: 'dry_run',
    max_pages: process.env.MAX_PAGES || 20,
    vision: process.env.VISION || 'auto',
  };
  const rows = config(fs.readFileSync(path, 'utf8'));
  const fields = metadata
    ? JSON.parse(fs.readFileSync(metadata, 'utf8'))
    : Object.fromEntries(rows.map((r) => [r.target, { type: r.type }]));
  const valid = prepare(rows, metaMap(fields));
  if (valid.length) {
    const pages = await load([() => fs.promises.readFile(file)], p);
    evaluate(valid, await extract(p, valid, pages), {}, p);
  }
  const result = report(rows, true);
  console.log(result.report);
  console.log(result.results_json);
}
main().catch((e) => {
  console.error(e instanceof PublicError ? e.message : 'Не удалось обработать файл');
  process.exitCode = 1;
});

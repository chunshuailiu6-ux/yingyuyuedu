const path = require('node:path');
const fs = require('node:fs');
const { createWorker } = require('tesseract.js');

async function run(langs) {
  const langPath = path.join(path.dirname(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')), '..', '..');
  const t0 = Date.now();
  const worker = await createWorker(langs, 1, {
    langPath: path.dirname(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')),
    gzip: true,
    cachePath: path.join(process.env.TEMP, 'tess-cache'),
    logger: () => {},
  });
  const buf = fs.readFileSync('test-pdfs/scan-page1.png');
  const { data } = await worker.recognize(buf, {}, { blocks: true, text: true });
  let words = 0;
  let lowConf = 0;
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) {
    words += 1;
    if (w.confidence < 60) lowConf += 1;
  }
  console.log(`[${langs}] 耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s 词数 ${words} 低置信 ${lowConf}`);
  console.log('  文本:', JSON.stringify((data.text || '').replace(/\s+/g, ' ').slice(0, 160)));
  await worker.terminate();
}

(async () => {
  await run('eng');
  await run('eng+chi_sim');
})().catch((e) => { console.error(e); process.exit(1); });

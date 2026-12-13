const path = require('node:path');
const fs = require('node:fs');
const { createWorker } = require('tesseract.js');

(async () => {
  const langPath = path.dirname(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'));
  console.log('langPath', langPath);
  const t0 = Date.now();
  const worker = await createWorker('eng', 1, {
    langPath,
    gzip: true,
    cachePath: path.join(process.env.TEMP, 'tess-cache'),
    logger: () => {},
  });
  const buf = fs.readFileSync('test-pdfs/scan-page1.png');
  const { data } = await worker.recognize(buf, {}, { blocks: true, text: true });
  const words = [];
  for (const block of data.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        for (const w of line.words || []) words.push(w);
      }
    }
  }
  console.log('耗时', ((Date.now() - t0) / 1000).toFixed(1), 's');
  console.log('行数', data.blocks?.length ?? 0, '词数', words.length);
  console.log('前 12 个词:', words.slice(0, 12).map((w) => `${w.text}@${Math.round(w.bbox.x0)},${Math.round(w.bbox.y0)}`).join(' | '));
  console.log('文本前 120:', JSON.stringify((data.text || '').slice(0, 120)));
  await worker.terminate();
})().catch((err) => { console.error('失败', err); process.exit(1); });

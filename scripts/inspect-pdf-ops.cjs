const fs = require('fs');
const path = require('path');
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
const { OPS } = pdfjs;

const names = ['bilingual.pdf', 'print-article.pdf', 'two-column.pdf', 'scan-only.pdf', 'reading-room.pdf'];
const imageOps = new Set(['paintImageXObject','paintImageXObjectRepeat','paintInlineImageXObject','paintImageMaskXObject','paintImageMaskXObjectGroup','paintImageMaskXObjectRepeat','paintJpegXObject','paintSolidColorImageMask'].map(k => OPS[k]));

(async () => {
  for (const name of names) {
    const file = path.resolve('test-pdfs', name);
    if (!fs.existsSync(file)) continue;
    const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 }).promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const ops = await page.getOperatorList();
      const images = ops.fnArray.filter(fn => imageOps.has(fn)).length;
      const paths = ops.fnArray.filter(fn => fn === OPS.constructPath).length;
      const text = await page.getTextContent();
      pages.push({ page: i, images, paths, items: text.items.length });
    }
    console.log(name, JSON.stringify(pages));
  }
})();

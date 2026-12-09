const { extractPdf } = require('../electron/pdf-text');

(async () => {
  for (const file of ['test-pdfs/reading-room.pdf', 'test-pdfs/two-column.pdf', 'test-pdfs/scan-only.pdf']) {
    const started = Date.now();
    try {
      const result = await extractPdf(file);
      console.log('===', file, '|', Date.now() - started, 'ms');
      console.log('title:', result.title, '| pages:', result.pages, '| paragraphs:', result.paragraphs.length);
      for (const paragraph of result.paragraphs.slice(0, 6)) {
        console.log(' -', paragraph.slice(0, 160));
      }
    } catch (err) {
      console.log('===', file, '| ERROR:', err.message);
    }
  }
})();

// Build a realistic PDF (embedded TrueType fonts, multi-page) with Chromium's
// own PDF printer so the importer can be checked against something closer to a
// document a reader would actually drop on the window.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const paragraphs = [
  'The Reading Room',
  'Every reader keeps a private library, even when the shelves are empty. It is made of sentences that arrived at the right hour, and of the patience to wait for the next one.',
  'Reading is a slow technology. It asks for a chair, a lamp, and the willingness to be detained by a single paragraph while the rest of the day argues for your attention.',
  'There is a practical side to this as well. Languages are not learned from lists; they are learned in context, at the moment a word stops being a definition and becomes something you have heard another person mean.',
  'So keep a pencil near. Mark the sentence that made you pause, and leave the margin a little more lived-in than you found it.',
  'A reader who annotates is not decorating the page. The marks are a record of where the argument caught, and rereading them a year later is a way of meeting the earlier self halfway.',
  'This paragraph exists mostly so the document runs past a single page, which is where header, footer and page-break handling starts to matter for an importer.',
  'Attention is not a spotlight but a hand that keeps returning to the same sentence. The eye moves first; the mind arrives later, and the lag is where understanding happens.',
  'A two column layout is common in journals, but this document stays in one column so the comparison with the hand-built fixtures remains honest.',
  'Finally, a short closing paragraph, because endings teach the eye where to stop.',
];

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font: 12pt/1.7 Georgia, serif; margin: 0; color: #111; }
  h1 { font-size: 22pt; margin: 0 0 18pt; }
  p { margin: 0 0 12pt; text-align: justify; }
  @page { margin: 26mm 22mm; }
</style></head><body>
<h1>${paragraphs[0]}</h1>
${[0, 1, 2, 3]
  .map(() => paragraphs.slice(1).map((p) => `<p>${p}</p>`).join('\n'))
  .join('\n')}
</body></html>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 820, height: 1000 });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const pdf = await win.webContents.printToPDF({ printBackground: true });
  const out = path.resolve('test-pdfs/print-article.pdf');
  fs.writeFileSync(out, pdf);
  console.log('written', out, pdf.length, 'bytes');
  app.quit();
});

// Build a bilingual PDF (English paragraph followed by its Chinese translation)
// so the importer's pairing logic can be checked end to end.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const pairs = [
  [
    'The Reading Room',
    '阅览室',
  ],
  [
    'Every reader keeps a private library, even when the shelves are empty. It is made of sentences that arrived at the right hour.',
    '每个读者都拥有一座私人图书馆，哪怕书架是空的。它由那些在正确时刻到来的句子组成。',
  ],
  [
    'Reading is a slow technology. It asks for a chair, a lamp, and the willingness to be detained by a single paragraph.',
    '阅读是一种缓慢的技术。它需要一把椅子、一盏灯，以及甘愿被一个段落留住的心意。',
  ],
  [
    'Languages are not learned from lists. They are learned in context, at the moment a word stops being a definition.',
    '语言不是从单词表里学会的。它们是在语境里学会的，在某个词不再只是释义的那一刻。',
  ],
  [
    'So keep a pencil near. Mark the sentence that made you pause.',
    '所以手边放一支铅笔。把让你停下来的那句话画出来。',
  ],
  [
    'A reader who annotates is not decorating the page. The marks are a record of where the argument caught.',
    '做批注的读者不是在装饰页面。那些记号记录了论证卡住的地方。',
  ],
  [
    'Attention is not a spotlight but a hand that keeps returning to the same sentence. The eye moves first; the mind arrives later.',
    '注意力不是探照灯，而是一只不断回到同一句话的手。眼睛先动，理解后到。',
  ],
  [
    'Two columns let a wide window breathe. The eye travels down one column and then begins again at the top of the next.',
    '两栏能让宽阔的窗口透气。目光沿着一栏向下，然后在下一栏的顶端重新开始。',
  ],
  [
    'A library is not a shelf of finished books. It is a record of the hours you gave to them.',
    '图书馆不是一排读完的书。它是你交给它们的那些小时的记录。',
  ],
];

const body = pairs
  .slice(1)
  .map(([en, zh]) => `<p class="en">${en}</p>\n<p class="zh">${zh}</p>`)
  .join('\n');

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font: 12pt/1.7 Georgia, 'Songti SC', serif; margin: 0; color: #111; }
  h1 { font-size: 22pt; margin: 0 0 18pt; }
  p { margin: 0 0 14pt; text-align: justify; }
  p.zh { font-size: 11pt; color: #333; margin-top: -2pt; }
  @page { margin: 26mm 22mm; }
</style></head><body>
<h1>${pairs[0][0]}</h1>
${body}
</body></html>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 820, height: 1000 });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const pdf = await win.webContents.printToPDF({ printBackground: true });
  const out = path.resolve('test-pdfs/bilingual.pdf');
  fs.writeFileSync(out, pdf);
  console.log('written', out, pdf.length, 'bytes');
  app.quit();
});

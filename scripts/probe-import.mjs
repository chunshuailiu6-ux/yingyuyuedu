import { _electron as electron } from 'playwright-core';
import os from 'node:os';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const tmp = path.join(os.tmpdir(), 'margin-import-test');
const app = await electron.launch({ args: ['.'], cwd: process.cwd() });
const page = await app.firstWindow();
await page.waitForSelector('.rail');
await page.waitForTimeout(600);

const files = ['library-at-night.txt', 'gbk-article.txt', 'reading-note.md', 'reading-room.html'].map((f) =>
  path.join(tmp, f)
);
const read = await page.evaluate(async (paths) => await window.margin.readDropped(paths), files);
for (const f of read) {
  console.log('---', f.name, '| ext:', f.ext, '| err:', f.error || '-');
  console.log('   ', JSON.stringify((f.text || '').slice(0, 90)));
}

const dropFile = async (name, content, type) => {
  await page.evaluate(
    async ({ name, content, type }) => {
      const file = new File([content], name, { type });
      const dt = new DataTransfer();
      dt.items.add(file);
      document.querySelector('.app').dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })
      );
    },
    { name, content, type }
  );
  await page.waitForTimeout(2200);
  const info = await page.evaluate(() => ({
    title: document.querySelector('.article-title')?.textContent,
    paras: Array.from(document.querySelectorAll('.article-body p')).map((p) =>
      (p.textContent || '').slice(0, 60)
    ),
  }));
  console.log('DROPPED', name, '=>', JSON.stringify(info));
  await page.locator('.reader-top .icon-btn').first().click();
  await page.waitForTimeout(700);
};

await dropFile(
  'notes-on-attention.md',
  '# Notes on Attention\n\nAttention is **not** a spotlight but a hand that keeps returning.\n\n- Sit still for ten minutes.\n- Notice when the mind leaves.\n',
  'text/markdown'
);

await dropFile(
  'the-reading-room.html',
  '<!doctype html><html><head><title>The Reading Room</title></head><body><h1>The Reading Room</h1><p>Light falls on the table at four in the afternoon.</p><ul><li>One chair</li><li>One lamp</li></ul></body></html>',
  'text/html'
);

console.log(
  'cards:',
  JSON.stringify(await page.evaluate(() => Array.from(document.querySelectorAll('.card-title')).map((e) => e.textContent)))
);

await app.close();

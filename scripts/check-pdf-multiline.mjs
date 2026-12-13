import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-multiline');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({
    title: imported.title, paragraphs: imported.paragraphs, source: imported.name,
    pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile,
  });
}, path.resolve('test-pdfs/print-article.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2800);

// 跨三行选中
await page.evaluate(() => {
  const lines = [...document.querySelectorAll('.pdf-page .pdf-line')].slice(1, 4);
  const range = document.createRange();
  range.setStart(lines[0].firstChild, 0);
  range.setEnd(lines[2].firstChild, Math.min(20, lines[2].textContent.length));
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  document.querySelector('.pdf-scroll').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
});
await page.waitForSelector('.toolbar .swatch', { timeout: 8000 });
await page.locator('.swatch[data-color="sky"]').click();
await page.waitForTimeout(700);
const info = await page.evaluate(() => {
  const rects = [...document.querySelectorAll('.pdf-hl-layer .pdf-hl')].map((el) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  });
  const lineBoxes = [...document.querySelectorAll('.pdf-page .pdf-line')].slice(1, 4).map((el) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  });
  return { rects, lineBoxes, quote: document.querySelector('.hl-pop-quote')?.textContent?.slice(0, 40) || null };
});
console.log('多行高亮:', JSON.stringify(info));
await app.close();

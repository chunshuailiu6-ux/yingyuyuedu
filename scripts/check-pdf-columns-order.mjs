import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-columns');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({
    title: imported.title, paragraphs: imported.paragraphs, source: imported.name,
    pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile,
  });
}, path.resolve('test-pdfs/two-column.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1400, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2600);

const order = await page.evaluate(() => [...document.querySelectorAll('.pdf-line')].map((el) => {
  const r = el.getBoundingClientRect();
  return `${Math.round(r.left)}| ${el.textContent.slice(0, 40)}`;
}));
console.log('DOM 顺序:');
for (const row of order) console.log(' ', row);

// 左栏跨三行选中
const picked = await page.evaluate(() => {
  const lines = [...document.querySelectorAll('.pdf-line')];
  const pageRect = document.querySelector('.pdf-page').getBoundingClientRect();
  const leftCol = lines.filter((el) => el.getBoundingClientRect().left - pageRect.left < pageRect.width / 2);
  const range = document.createRange();
  range.setStart(leftCol[0].firstChild, 0);
  range.setEnd(leftCol[2].firstChild, Math.min(30, leftCol[2].textContent.length));
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  document.querySelector('.pdf-scroll').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  return sel.toString();
});
console.log('左栏选中:', JSON.stringify(picked));
await page.waitForSelector('.toolbar .swatch', { timeout: 8000 });
await page.locator('.tb-btn', { hasText: '译' }).click();
await page.waitForTimeout(1800);
console.log('查询原文:', JSON.stringify(await page.evaluate(() => document.querySelector('.trans-query')?.textContent || null)));
await app.close();

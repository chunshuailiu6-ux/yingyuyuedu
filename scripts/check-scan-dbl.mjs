// 扫描件双击查词：看词卡到底出没出
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-dbl');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, path.resolve('test-pdfs/scanned.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-ocr', { timeout: 120000 });
await page.waitForTimeout(400);

const res = await page.evaluate(() => {
  const word = [...document.querySelectorAll('.pdf-ocr .pdf-ocr-word')].find((w) => w.textContent.trim() === 'Languages');
  const range = document.createRange();
  range.selectNodeContents(word);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  const r = word.getBoundingClientRect();
  const target = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 6));
  target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  return { target: target.className, selected: sel.toString().trim(), hasWordcard: Boolean(document.querySelector('.wordcard')), inspector: Boolean(document.querySelector('.inspector')) };
});
await page.waitForTimeout(1500);
const after = await page.evaluate(() => ({
  wordcard: document.querySelector('.wordcard')?.textContent?.slice(0, 60) || null,
  inspector: Boolean(document.querySelector('.inspector')),
  inspectorQuery: document.querySelector('.trans-query')?.textContent || null,
}));
console.log('双击:', JSON.stringify(res));
console.log('之后:', JSON.stringify(after));
await app.close();

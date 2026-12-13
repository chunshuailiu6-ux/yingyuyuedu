// 缩放时阅读位置也要稳住
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-zoom-anchor');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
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
await page.waitForTimeout(2600);

const readTop = () => page.evaluate(() => {
  const scroll = document.querySelector('.pdf-scroll');
  const host = scroll.getBoundingClientRect();
  const first = [...document.querySelectorAll('.pdf-line')]
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => r.bottom > host.top + 4)
    .sort((a, b) => a.r.top - b.r.top)[0];
  return {
    top: first?.el.textContent?.slice(0, 30) || null,
    offset: first ? Math.round(first.r.top - host.top) : null,
    scrollTop: Math.round(scroll.scrollTop),
  };
});

await page.evaluate(() => document.querySelectorAll('.pdf-page')[1].scrollIntoView({ block: 'start' }));
await page.waitForTimeout(900);
const before = await readTop();
await page.mouse.move(760, 520);
await page.keyboard.down('Control');
await page.mouse.wheel(0, -120);
await page.keyboard.up('Control');
await page.waitForTimeout(1500);
const after = await readTop();
console.log('缩放前:', JSON.stringify(before));
console.log('缩放后:', JSON.stringify(after));
await app.close();

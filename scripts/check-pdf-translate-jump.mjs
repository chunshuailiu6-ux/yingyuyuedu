// 选中后点翻译，阅读位置会不会跳
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-translate-jump');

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

const readTop = () => page.evaluate(() => {
  const scroll = document.querySelector('.pdf-scroll');
  const host = scroll.getBoundingClientRect();
  const lines = [...document.querySelectorAll('.pdf-line')];
  const first = lines
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => r.bottom > host.top)
    .sort((a, b) => a.r.top - b.r.top)[0];
  const pages = [...document.querySelectorAll('.pdf-page')];
  return {
    scrollTop: Math.round(scroll.scrollTop),
    scrollHeight: Math.round(scroll.scrollHeight),
    pageWidth: Math.round(pages[0].getBoundingClientRect().width),
    topLine: first?.el.textContent?.slice(0, 34) || null,
    topOffset: first ? Math.round(first.r.top - host.top) : null,
    visiblePage: pages.findIndex((el) => el.getBoundingClientRect().bottom > host.top + 20) + 1,
  };
});

// 滚到第二页
await page.evaluate(() => {
  const pages = [...document.querySelectorAll('.pdf-page')];
  pages[1].scrollIntoView({ block: 'start' });
});
await page.waitForTimeout(1200);
const before = await readTop();
console.log('翻译前:', JSON.stringify(before));

// 选中一段文字
await page.evaluate(() => {
  const host = document.querySelector('.pdf-scroll').getBoundingClientRect();
  const line = [...document.querySelectorAll('.pdf-line')].find((el) => {
    const r = el.getBoundingClientRect();
    return r.top > host.top + 80 && r.top < host.top + 200;
  });
  const range = document.createRange();
  range.selectNodeContents(line);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  document.querySelector('.pdf-scroll').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
});
await page.waitForSelector('.toolbar .swatch', { timeout: 8000 });
const picked = await page.evaluate(() => window.getSelection()?.toString().slice(0, 40));
await page.locator('.tb-btn', { hasText: '译' }).click();
await page.waitForTimeout(2500);
const after = await readTop();
console.log('选中:', JSON.stringify(picked));
console.log('翻译后:', JSON.stringify(after));
console.log('查询框里的原文:', await page.evaluate(() => document.querySelector('.trans-query')?.textContent?.slice(0, 60) || null));
await page.screenshot({ path: 'shots/74-translate-jump.png', timeout: 30000 });
await app.close();

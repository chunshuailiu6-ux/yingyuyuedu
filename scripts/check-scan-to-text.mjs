// 打开扫描件：先显示进度，转完自动变成正文（普通文本文章）
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-to-text');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.rail', { timeout: 25000 });
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, path.resolve('test-pdfs/scanned.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2500);
const during = await page.evaluate(() => ({
  convert: document.querySelector('.pdf-convert')?.textContent || null,
  pdfPages: document.querySelectorAll('.pdf-page').length,
  bodyParas: document.querySelectorAll('.para').length,
}));
console.log('进行中', JSON.stringify(during));
await page.waitForSelector('.para', { timeout: 240000 });
await page.waitForTimeout(1500);
const done = await page.evaluate(() => {
  const paras = [...document.querySelectorAll('.para')].map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim());
  const article = document.querySelector('.reader-title')?.textContent;
  return {
    title: article,
    paras: paras.length,
    chars: paras.join('').length,
    head: paras.slice(0, 3).map((p) => p.slice(0, 70)),
    pdfLeft: document.querySelectorAll('.pdf-page').length,
    fontSize: getComputedStyle(document.querySelector('.para')).fontSize,
    lineHeight: getComputedStyle(document.querySelector('.para')).lineHeight,
  };
});
console.log('转完', JSON.stringify(done));
await page.screenshot({ path: 'shots/86-scan-body.png', timeout: 60000 });
await app.close();

// 缩放后高亮是否还贴着字；删除文章是否清掉 PDF 原件
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-zoom');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);

const created = await page.evaluate(async (pdfPath) => {
  const [imported] = await window.margin.readDropped([pdfPath]);
  const article = await window.margin.articles.create({
    title: imported.title,
    paragraphs: imported.paragraphs,
    source: imported.name,
    pages: imported.pages,
    kind: imported.kind,
    pdfFile: imported.pdfFile,
  });
  return { id: article.id, pdfFile: article.pdfFile };
}, path.resolve('test-pdfs/print-article.pdf'));

const pdfPath = path.join(PROFILE, 'data', 'pdfs', created.pdfFile);
console.log('原件存在:', fs.existsSync(pdfPath), fs.existsSync(pdfPath) ? fs.statSync(pdfPath).size : 0);

await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1500, 1000);
  win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2800);

// 选中一段 → 高亮
await page.evaluate(() => {
  const layer = document.querySelector('.pdf-page .pdf-text');
  const spans = [...layer.querySelectorAll('span')].filter((s) => (s.textContent || '').trim().length > 3);
  const range = document.createRange();
  range.setStart(spans[2].firstChild, 0);
  range.setEnd(spans[2].firstChild, spans[2].firstChild.length);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  document.querySelector('.pdf-scroll').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
});
await page.waitForSelector('.toolbar .swatch', { timeout: 8000 });
const before = await page.evaluate(() => {
  const layer = document.querySelector('.pdf-page .pdf-text');
  const spans = [...layer.querySelectorAll('span')].filter((s) => (s.textContent || '').trim().length > 3);
  const span = spans[2].getBoundingClientRect();
  return { spanLeft: Math.round(span.left), spanTop: Math.round(span.top), pageWidth: Math.round(document.querySelector('.pdf-page').getBoundingClientRect().width) };
});
await page.locator('.swatch[data-color="sage"]').click();
await page.waitForTimeout(600);

const measure = () =>
  page.evaluate(() => {
    const layer = document.querySelector('.pdf-page .pdf-text');
    const spans = [...layer.querySelectorAll('span')].filter((s) => (s.textContent || '').trim().length > 3);
    const span = spans[2].getBoundingClientRect();
    const overlay = document.querySelector('.pdf-hl-layer .pdf-hl').getBoundingClientRect();
    return {
      dx: Math.round(overlay.left - span.left),
      dy: Math.round(overlay.top - span.top),
      overlayW: Math.round(overlay.width),
      spanW: Math.round(span.width),
      pageWidth: Math.round(document.querySelector('.pdf-page').getBoundingClientRect().width),
      spans: document.querySelectorAll('.pdf-text span').length,
    };
  });

console.log('缩放前:', JSON.stringify(await measure()));

// Ctrl + 滚轮放大两下
await page.mouse.move(800, 500);
for (let i = 0; i < 2; i += 1) {
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -120);
  await page.keyboard.up('Control');
  await page.waitForTimeout(400);
}
await page.waitForTimeout(1500);
console.log('放大后:', JSON.stringify(await measure()));

// 用面板缩到 75%
await page.locator('.icon-btn[title="缩放"]').click();
await page.waitForTimeout(300);
await page.locator('.pref-seg button', { hasText: '75%' }).click();
await page.waitForTimeout(1500);
console.log('75%后:', JSON.stringify(await measure()));
await page.screenshot({ path: 'shots/67-pdf-zoom.png', timeout: 30000 });

// 删除文章 → 原件应被清掉
await page.locator('.icon-btn[title="返回书架"]').click();
await page.waitForTimeout(700);
await page.evaluate(async (id) => window.margin.articles.remove(id), created.id);
await page.waitForTimeout(600);
console.log('删除后原件存在:', fs.existsSync(pdfPath));
await app.close();

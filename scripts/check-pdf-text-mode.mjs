// PDF 按原文排版：真文字、行位置贴合、选中不出重影、高亮压得准
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-text-mode');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200));
});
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
  return { id: article.id, pages: article.pages };
}, path.resolve('test-pdfs/print-article.pdf'));

await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1500, 1000);
  win.center();
});
await page.waitForTimeout(400);
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(3000);

const view = await page.evaluate(() => {
  const pages = [...document.querySelectorAll('.pdf-page')];
  const lines = [...document.querySelectorAll('.pdf-line')];
  const canvases = document.querySelectorAll('.pdf-page canvas').length;
  const first = lines[0];
  const style = first ? getComputedStyle(first) : null;
  return {
    pages: pages.length,
    canvases,
    lines: lines.length,
    firstText: first?.textContent?.slice(0, 60),
    fontSize: style?.fontSize,
    color: style?.color,
    selectable: style?.userSelect,
    pageWidth: pages[0] ? Math.round(pages[0].getBoundingClientRect().width) : 0,
    texts: document.querySelectorAll('.pdf-lines').length,
  };
});
console.log('视图:', JSON.stringify(view));

// 行的位置是否跟 PDF 一致：同一页里行间距应当均匀
const grid = await page.evaluate(() => {
  const lines = [...document.querySelectorAll('.pdf-page .pdf-line')]
    .map((el) => el.getBoundingClientRect())
    .sort((a, b) => a.top - b.top);
  const gaps = [];
  for (let i = 1; i < Math.min(lines.length, 12); i += 1) gaps.push(Math.round(lines[i].top - lines[i - 1].top));
  return { count: lines.length, gaps: gaps.slice(0, 8), widthFit: [] };
});
console.log('行:', JSON.stringify(grid));

// 选中一行：选区矩形应当和文字框重合（没有偏移 = 没有重影）
const sel = await page.evaluate(() => {
  const line = document.querySelector('.pdf-page .pdf-line');
  const range = document.createRange();
  range.selectNodeContents(line);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  document.querySelector('.pdf-scroll').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  const box = line.getBoundingClientRect();
  const r = range.getClientRects()[0];
  return {
    text: sel.toString().slice(0, 40),
    dx: Math.round(r.left - box.left),
    dy: Math.round(r.top - box.top),
    dw: Math.round(r.width - box.width),
  };
});
console.log('选中:', JSON.stringify(sel));

await page.waitForSelector('.toolbar .swatch', { timeout: 8000 });
await page.locator('.swatch[data-color="sage"]').click();
await page.waitForTimeout(700);
console.log(
  '高亮:',
  JSON.stringify(
    await page.evaluate(() => {
      const line = document.querySelector('.pdf-page .pdf-line').getBoundingClientRect();
      const hl = document.querySelector('.pdf-hl-layer .pdf-hl').getBoundingClientRect();
      return {
        count: document.querySelectorAll('.pdf-hl-layer .pdf-hl').length,
        dx: Math.round(hl.left - line.left),
        dy: Math.round(hl.top - line.top),
        dw: Math.round(hl.width - line.width),
      };
    })
  )
);

// 点高亮 → 弹层
await page.evaluate(() => {
  const hl = document.querySelector('.pdf-hl-layer .pdf-hl').getBoundingClientRect();
  const el = document.elementFromPoint(hl.left + 4, hl.top + hl.height / 2);
  el?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: hl.left + 4, clientY: hl.top + hl.height / 2 }));
});
await page.waitForTimeout(500);
console.log('点高亮:', await page.evaluate(() => document.querySelector('.hl-pop-quote')?.textContent?.slice(0, 30) || null));

// 缩放后行仍然贴住、高亮仍然贴住
await page.mouse.move(800, 500);
await page.keyboard.down('Control');
await page.mouse.wheel(0, -120);
await page.keyboard.up('Control');
await page.waitForTimeout(1500);
console.log(
  '放大后:',
  JSON.stringify(
    await page.evaluate(() => {
      const line = document.querySelector('.pdf-page .pdf-line').getBoundingClientRect();
      const hl = document.querySelector('.pdf-hl-layer .pdf-hl').getBoundingClientRect();
      return {
        pageWidth: Math.round(document.querySelector('.pdf-page').getBoundingClientRect().width),
        dx: Math.round(hl.left - line.left),
        dw: Math.round(hl.width - line.width),
        lines: document.querySelectorAll('.pdf-line').length,
      };
    })
  )
);

await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2500);
console.log('重载后:', JSON.stringify(await page.evaluate(() => ({ lines: document.querySelectorAll('.pdf-line').length, hls: document.querySelectorAll('.pdf-hl').length }))));
await page.screenshot({ path: 'shots/70-pdf-text-mode.png', timeout: 30000 });
await app.close();

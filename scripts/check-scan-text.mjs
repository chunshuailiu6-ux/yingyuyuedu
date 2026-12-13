// 扫描件：页面上应该只剩识别出来的文字，没有位图；选中/高亮照常
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-text-only');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
await page.waitForSelector('.rail', { timeout: 25000 });
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({
    title: imported.title,
    paragraphs: imported.paragraphs,
    source: imported.name,
    pages: imported.pages,
    kind: imported.kind,
    pdfFile: imported.pdfFile,
  });
}, path.resolve('test-pdfs/scanned.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(900);
await page.locator('.card').first().click();
await page.waitForTimeout(1800);
const pending = await page.evaluate(() => {
  const host = document.querySelector('.pdf-page');
  return {
    canvases: host.querySelectorAll('canvas').length,
    ocrRuns: host.querySelectorAll('.pdf-run-ocr').length,
    badge: host.querySelector('.pdf-ocr-badge')?.textContent || null,
  };
});
console.log('识别中', JSON.stringify(pending));
await page.waitForTimeout(10000);
const done = await page.evaluate(() => {
  const host = document.querySelector('.pdf-page');
  const hostRect = host.getBoundingClientRect();
  const runs = [...host.querySelectorAll('.pdf-run-ocr')];
  const text = (host.querySelector('.pdf-lines')?.textContent || '').replace(/\u00A0/g, ' ');
  const first = runs.slice(0, 5).map((el) => {
    const r = el.getBoundingClientRect();
    return [Math.round(r.left - hostRect.left), Math.round(r.top - hostRect.top), el.textContent];
  });
  const range = document.createRange();
  const last = runs[Math.min(11, runs.length - 1)];
  range.setStart(runs[0].firstChild, 0);
  range.setEnd(last.firstChild, last.textContent.length);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  host.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  return { canvases: host.querySelectorAll('canvas').length, runs: runs.length, head: text.slice(0, 80), first, copied: sel.toString().slice(0, 80) };
});
console.log('识别后', JSON.stringify(done));
await page.waitForTimeout(500);
const hl = await page.evaluate(() => {
  const host = document.querySelector('.pdf-page');
  const hostRect = host.getBoundingClientRect();
  const boxes = [...host.querySelectorAll('.pdf-hl')].map((el) => {
    const r = el.getBoundingClientRect();
    return [Math.round(r.left - hostRect.left), Math.round(r.top - hostRect.top), Math.round(r.width), Math.round(r.height)];
  });
  return { count: boxes.length, boxes };
});
console.log('高亮', JSON.stringify(hl));
await page.screenshot({ path: 'shots/83-scan-text.png', timeout: 60000 });
await app.close();

// 英文扫描件转文字后的版面统计：多少行、字号分布、文字覆盖到的范围
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-text-layout');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, path.resolve('test-pdfs/scanned.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-run-ocr', { timeout: 240000 });
await page.waitForTimeout(1500);
const out = await page.evaluate(() => {
  const host = document.querySelector('.pdf-page');
  const hostRect = host.getBoundingClientRect();
  const runs = [...host.querySelectorAll('.pdf-run-ocr')].map((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left - hostRect.left, right: r.right - hostRect.left, top: r.top - hostRect.top, bottom: r.bottom - hostRect.top, size: parseFloat(getComputedStyle(el).fontSize), text: el.textContent };
  });
  const rowMap = new Map();
  for (const r of runs) {
    const key = Math.round((r.top + r.bottom) / 2);
    rowMap.set(key, (rowMap.get(key) || 0) + 1);
  }
  const sizes = [...new Set(runs.map((r) => Math.round(r.size)))].sort((a, b) => a - b);
  const minLeft = Math.min(...runs.map((r) => r.left));
  const maxRight = Math.max(...runs.map((r) => r.right));
  const minTop = Math.min(...runs.map((r) => r.top));
  const maxBottom = Math.max(...runs.map((r) => r.bottom));
  return {
    runs: runs.length,
    rows: rowMap.size,
    sizes,
    box: [Math.round(minLeft), Math.round(minTop), Math.round(maxRight), Math.round(maxBottom)],
    page: [Math.round(hostRect.width), Math.round(hostRect.height)],
    title: runs.slice(0, 3).map((r) => [r.text, Math.round(r.size)]),
  };
});
console.log(JSON.stringify(out));
await page.screenshot({ path: 'shots/83-scan-text.png', timeout: 60000 });
await app.close();

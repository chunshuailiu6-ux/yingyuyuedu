// 扫描件转文字后：行数、字数、有没有互相压字
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-text-stats');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
await page.evaluate(async (p) => {
  await window.margin.settings.set({ ocrLang: 'eng+chi_sim' });
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, path.resolve('test-pdfs/cn-scanned.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-run-ocr', { timeout: 240000 });
await page.waitForTimeout(1200);
const stats = await page.evaluate(() => {
  const host = document.querySelector('.pdf-page');
  const hostRect = host.getBoundingClientRect();
  const runs = [...host.querySelectorAll('.pdf-run-ocr')].map((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, size: parseFloat(getComputedStyle(el).fontSize), text: el.textContent };
  });
  const rows = new Map();
  for (const r of runs) rows.set(Math.round((r.top + r.bottom) / 2), (rows.get(Math.round((r.top + r.bottom) / 2)) || 0) + 1);
  let overlap = 0;
  for (let a = 0; a < runs.length; a += 1) {
    for (let b = a + 1; b < runs.length; b += 1) {
      const x = Math.min(runs[a].right, runs[b].right) - Math.max(runs[a].left, runs[b].left);
      const y = Math.min(runs[a].bottom, runs[b].bottom) - Math.max(runs[a].top, runs[b].top);
      if (x > 2 && y > runs[a].size * 0.4) overlap += 1;
    }
  }
  const text = (host.querySelector('.pdf-lines')?.textContent || '').replace(/\u00A0/g, ' ');
  return { runs: runs.length, chars: text.length, rows: rows.size, overlap, canvases: host.querySelectorAll('canvas').length, head: text.slice(0, 60), pageW: Math.round(hostRect.width) };
});
console.log(JSON.stringify(stats));
await app.close();

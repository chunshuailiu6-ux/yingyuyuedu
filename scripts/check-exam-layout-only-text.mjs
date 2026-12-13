// 试卷每页：文字块有没有超界/互相压住；顺带看扫描页有没有留下画布
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const source = path.join(process.env.APPDATA, 'Margin', 'data', 'pdfs', 'c73c5e67-9378-4484-870d-fe180bf2a637.pdf');
const copy = path.join(os.tmpdir(), 'exam-overlap.pdf');
fs.copyFileSync(source, copy);
const PROFILE = prepareProfile('exam-overlap');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.name.replace(/\.pdf$/i, ''), paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, copy);
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-run', { timeout: 120000 });
await page.waitForTimeout(2000);
// 滚到最后，让所有页都渲染出来
for (let i = 0; i < 30; i += 1) {
  await page.evaluate(() => document.querySelector('.pdf-scroll').scrollBy(0, 1200));
  await page.waitForTimeout(180);
}
await page.waitForTimeout(1500);
const report = await page.evaluate(() => {
  const rows = [];
  for (const el of document.querySelectorAll('.pdf-page')) {
    const pageRect = el.getBoundingClientRect();
    const runs = [...el.querySelectorAll('.pdf-run')].map((run) => run.getBoundingClientRect()).filter((r) => r.width > 0);
    let overflow = 0;
    let overlap = 0;
    for (const r of runs) {
      if (r.right > pageRect.right - 2 || r.left < pageRect.left - 2) overflow += 1;
    }
    for (let i = 0; i < runs.length; i += 1) {
      for (let j = i + 1; j < runs.length; j += 1) {
        const a = runs[i];
        const b = runs[j];
        const dx = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const dy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (dx > 2 && dy > 3) overlap += 1;
      }
    }
    rows.push({ runs: runs.length, overflow, overlap, canvas: Boolean(el.querySelector('canvas')) });
  }
  return {
    pages: rows.length,
    canvases: document.querySelectorAll('.pdf-scroll canvas').length,
    worstOverflow: Math.max(...rows.map((r) => r.overflow)),
    worstOverlap: Math.max(...rows.map((r) => r.overlap)),
    emptyPages: rows.filter((r) => r.runs === 0).length,
    totalRuns: rows.reduce((sum, r) => sum + r.runs, 0),
    withCanvas: rows.filter((r) => r.canvas).length,
  };
});
console.log('试卷排版:', JSON.stringify(report));
await page.screenshot({ path: 'shots/91-exam-text-pages.png', timeout: 60000 });
await app.close();

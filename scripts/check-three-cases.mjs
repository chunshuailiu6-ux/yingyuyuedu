// 三种 PDF 各自的处理：试卷（扫描图 + 文字层）、纯图片扫描件、带插图的文字版
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const source = path.join(process.env.APPDATA, 'Margin', 'data', 'pdfs', 'c73c5e67-9378-4484-870d-fe180bf2a637.pdf');
const copy = path.join(os.tmpdir(), 'exam-slow.pdf');
fs.copyFileSync(source, copy);
const PROFILE = prepareProfile('three-checks');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });

const cases = [
  { file: copy },
  { file: path.resolve('test-pdfs/scanned.pdf') },
  { file: path.resolve('test-pdfs/text-and-image.pdf') },
];
for (const item of cases) {
  await page.evaluate(async (file) => {
    const [imported] = await window.margin.readDropped([file]);
    await window.margin.articles.create({
      title: imported.name.replace(/\.pdf$/i, ''),
      paragraphs: imported.paragraphs,
      source: imported.name,
      pages: imported.pages,
      kind: imported.kind,
      pdfFile: imported.pdfFile,
    });
  }, item.file);
}
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1500, 1000);
  win.center();
});

/** 打开某一篇，滚到底，量它的排版 */
async function inspect(title, { slow = true, waitOcr = false } = {}) {
  await page.evaluate(() => location.reload());
  await page.waitForSelector('.card', { timeout: 25000 });
  await page.locator('.card', { hasText: title }).first().click();
  await page.waitForSelector('.pdf-page', { timeout: 120000 });
  if (waitOcr) {
    await page.waitForSelector('.pdf-run', { timeout: 240000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
  }
  const height = await page.evaluate(() => document.querySelector('.pdf-scroll').scrollHeight);
  const step = slow ? 380 : 1500;
  for (let y = 0; y < height; y += step) {
    await page.evaluate((top) => {
      document.querySelector('.pdf-scroll').scrollTop = top;
    }, y);
    await page.waitForTimeout(slow ? 220 : 120);
  }
  await page.waitForTimeout(1200);
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll('.pdf-page')].map((el) => {
      const pageRect = el.getBoundingClientRect();
      const runs = [...el.querySelectorAll('.pdf-run')].map((run) => run.getBoundingClientRect()).filter((r) => r.width > 0);
      let overflow = 0;
      for (const r of runs) if (r.right > pageRect.right - 2 || r.left < pageRect.left - 2) overflow += 1;
      let overlap = 0;
      for (let i = 0; i < runs.length; i += 1) {
        for (let j = i + 1; j < runs.length; j += 1) {
          const a = runs[i];
          const b = runs[j];
          const dx = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const dy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (dx > 2 && dy > 3) overlap += 1;
        }
      }
      return { runs: runs.length, overflow, overlap, canvas: Boolean(el.querySelector('canvas')) };
    });
    return {
      pages: rows.length,
      totalRuns: rows.reduce((sum, r) => sum + r.runs, 0),
      emptyPages: rows.filter((r) => r.runs === 0).length,
      canvases: document.querySelectorAll('.pdf-scroll canvas').length,
      worstOverflow: Math.max(0, ...rows.map((r) => r.overflow)),
      worstOverlap: Math.max(0, ...rows.map((r) => r.overlap)),
      badges: [...document.querySelectorAll('.pdf-ocr-badge')].map((b) => (b.textContent || '').trim().slice(0, 12)),
    };
  });
}

console.log('试卷(只有文字)', JSON.stringify(await inspect('exam-slow')));
await page.screenshot({ path: 'shots/92-exam-pages-slow.png', timeout: 60000 });
console.log('纯图片扫描件', JSON.stringify(await inspect('scanned', { slow: false, waitOcr: true })));
await page.screenshot({ path: 'shots/93-scan-text-only.png', timeout: 60000 });
console.log('带插图文字版', JSON.stringify(await inspect('text-and-image', { slow: false })));
await page.screenshot({ path: 'shots/94-figure-kept.png', timeout: 60000 });
await app.close();

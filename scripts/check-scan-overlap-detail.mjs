// 两个扫描件的压字情况（含每块算出来的字距/缩放）
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-overlap-detail');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, path.resolve('test-pdfs/cn-scanned.pdf'));
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, path.resolve('test-pdfs/scanned.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
for (const label of ['中文扫描', '英文扫描']) {
  const cards = page.locator('.card');
  const index = label === '中文扫描' ? 0 : 1;
  await cards.nth(index).click();
  await page.waitForSelector('.pdf-run-ocr', { timeout: 240000 });
  await page.waitForTimeout(1000);
  const info = await page.evaluate(() => {
    const host = document.querySelector('.pdf-page');
    const runs = [...host.querySelectorAll('.pdf-run-ocr')].map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        left: r.left, right: r.right, top: r.top, bottom: r.bottom, size: parseFloat(cs.fontSize),
        text: el.textContent, ls: cs.letterSpacing, tf: cs.transform, dw: Number(el.dataset.w || 0), w: r.width,
      };
    });
    const hits = [];
    for (let a = 0; a < runs.length; a += 1) {
      for (let b = a + 1; b < runs.length; b += 1) {
        const x = Math.min(runs[a].right, runs[b].right) - Math.max(runs[a].left, runs[b].left);
        const y = Math.min(runs[a].bottom, runs[b].bottom) - Math.max(runs[a].top, runs[b].top);
        if (x > 2 && y > runs[a].size * 0.4) hits.push({ x: Math.round(x), a: runs[a].text.slice(0, 6), b: runs[b].text.slice(0, 6), ls: runs[a].ls, tf: runs[a].tf.slice(0, 22), dw: Math.round(runs[a].dw), w: Math.round(runs[a].w) });
      }
    }
    hits.sort((p, q) => q.x - p.x);
    return { runs: runs.length, overlap: hits.length, worst: hits.slice(0, 4) };
  });
  console.log(label, JSON.stringify(info));
  await page.locator('.icon-btn[title="返回书架"]').click();
  await page.waitForTimeout(800);
}
await app.close();

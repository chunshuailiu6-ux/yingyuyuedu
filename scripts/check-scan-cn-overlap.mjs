// 中文扫描件压字细节
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-cn-overlap');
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
      if (x > 2 && y > runs[a].size * 0.4) hits.push({ x: Math.round(x), a: runs[a].text.slice(0, 8), b: runs[b].text.slice(0, 8), ls: runs[a].ls, tf: runs[a].tf.slice(0, 20), dw: Math.round(runs[a].dw), w: Math.round(runs[a].w) });
    }
  }
  hits.sort((p, q) => q.x - p.x);
  return { runs: runs.length, overlap: hits.length, worst: hits.slice(0, 5) };
});
console.log(JSON.stringify(info));
await app.close();

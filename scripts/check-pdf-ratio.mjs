import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-ratio');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({
    title: imported.title, paragraphs: imported.paragraphs, source: imported.name,
    pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile,
  });
}, path.resolve('test-pdfs/print-article.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2600);
const rows = await page.evaluate(() => {
  return [...document.querySelectorAll('.pdf-page .pdf-line')].map((el) => {
    const m = el.style.transform.match(/scaleX\(([\d.]+)\)/);
    return {
      ratio: m ? Number(m[1]) : 1,
      target: Number(el.dataset.w || 0),
      text: el.textContent.slice(0, 34),
      words: el.textContent.trim().split(/\s+/).length,
    };
  }).sort((a, b) => b.ratio - a.ratio);
});
console.log('ratio 最高 8 行:');
for (const r of rows.slice(0, 8)) console.log(JSON.stringify(r));
const buckets = {};
for (const r of rows) {
  const k = r.ratio <= 1.02 ? '<=1.02' : r.ratio <= 1.06 ? '<=1.06' : r.ratio <= 1.12 ? '<=1.12' : '>1.12';
  buckets[k] = (buckets[k] || 0) + 1;
}
console.log('分布:', JSON.stringify(buckets));
await app.close();

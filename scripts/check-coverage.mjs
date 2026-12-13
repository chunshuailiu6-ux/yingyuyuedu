// 各份样例的「整页图片」比例：文字版 PDF 应该接近 0，扫描件接近 1
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('coverage-check');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
const files = ['print-article.pdf', 'two-column.pdf', 'bilingual.pdf', 'text-and-image.pdf', 'cn-text.pdf', 'scanned.pdf', 'cn-scanned.pdf', 'bilingual-scan.pdf'];
const out = await page.evaluate(async (names) => {
  const rows = [];
  for (const name of names) {
    const [imported] = await window.margin.readDropped([name]);
    const article = await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
    const payload = await window.margin.pdfData(article.id);
    const doc = await window.__marginPdf.openPdf(payload.data);
    const n = doc.numPages;
    const picks = n <= 3 ? [...Array(n).keys()].map((i) => i + 1) : [1, Math.ceil(n / 2), n];
    const covers = [];
    for (const num of picks) {
      const pdfPage = await doc.getPage(num);
      covers.push(Number((await window.__marginPdf.pageImageCoverage(pdfPage)).toFixed(2)));
      const runs = await window.__marginPdf.pageRuns(pdfPage);
      if (num === picks[0]) rows.push({ name, pages: n, runs: runs.length, first: (runs[0]?.str || '').slice(0, 20) });
    }
    rows[rows.length - 1].covers = covers;
    await window.margin.articles.remove(article.id);
  }
  return rows;
}, files.map((f) => path.resolve('test-pdfs', f)));
for (const row of out) console.log(JSON.stringify(row));
await app.close();

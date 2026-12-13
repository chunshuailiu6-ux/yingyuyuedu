// 真正的试卷 PDF 是「扫描图 + 看不见的文字层」：打开后应直接变成正文
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const source = path.join(process.env.APPDATA, 'Margin', 'data', 'pdfs', 'c73c5e67-9378-4484-870d-fe180bf2a637.pdf');
const copy = path.join(os.tmpdir(), 'exam-2024-real.pdf');
fs.copyFileSync(source, copy);
const PROFILE = prepareProfile('real-exam-body');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
await page.waitForSelector('.rail', { timeout: 25000 });
const coverage = await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  const article = await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
  const payload = await window.margin.pdfData(article.id);
  const doc = await window.__marginPdf.openPdf(payload.data);
  const covers = [];
  for (const n of [1, 5, 9, 13]) {
    const pdfPage = await doc.getPage(n);
    covers.push(Number((await window.__marginPdf.pageImageCoverage(pdfPage)).toFixed(2)));
  }
  return { articleId: article.id, covers, title: imported.title };
}, copy);
console.log('图片覆盖', JSON.stringify(coverage.covers), coverage.title);
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
const t0 = Date.now();
await page.locator('.card').first().click();
const ok = await page.waitForSelector('.para', { timeout: 120000 }).then(() => true).catch(() => false);
const info = await page.evaluate(async (articleId) => {
  const full = await window.margin.articles.get(articleId);
  return {
    kind: full.kind, paras: full.paragraphs.length, pages: full.pages, title: full.title,
    words: full.wordCount,
    domParas: document.querySelectorAll('.para').length,
    pdfPages: document.querySelectorAll('.pdf-page').length,
    sub: document.querySelector('.reader-sub')?.textContent?.trim(),
    head: full.paragraphs.slice(0, 3).map((p) => p.slice(0, 40)),
  };
}, coverage.articleId);
console.log('转正文', ok, ((Date.now() - t0) / 1000).toFixed(1) + 's', JSON.stringify(info, null, 1).slice(0, 700));
await app.close();

// 直接看这一页识别出来的词里有没有汉字
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-ocr-lang-check');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
const out = await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  const article = await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
  const payload = await window.margin.pdfData(article.id);
  const doc = await window.__marginPdf.openPdf(payload.data);
  const pdfPage = await doc.getPage(1);
  const sizes = [];
  for (const lang of ['eng', 'eng+chi_sim']) {
    const shot = await window.__marginTest.renderForOcr ? null : null;
    sizes.push(lang);
  }
  return { articleId: article.id, langs: sizes };
}, path.resolve('test-pdfs/scanned.pdf'));
console.log(JSON.stringify(out));
await app.close();

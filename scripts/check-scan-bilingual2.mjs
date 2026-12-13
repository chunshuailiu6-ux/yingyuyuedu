import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-bilingual2');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
const id = await page.evaluate(async (p) => {
  await window.margin.settings.set({ ocrLang: 'eng+chi_sim' });
  const [imported] = await window.margin.readDropped([p]);
  const article = await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
  return article.id;
}, path.resolve('test-pdfs/scanned.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card').first().click();
await page.waitForSelector('.para', { timeout: 300000 });
await page.waitForTimeout(800);
const info = await page.evaluate(async (articleId) => {
  const full = await window.margin.articles.get(articleId);
  const cjk = (full.paragraphs.join('').match(/[\u4e00-\u9fff]/g) || []).length;
  const cache = await window.margin.ocrPage ? 'has-ocr' : 'no-ocr';
  return {
    kind: full.kind,
    paras: full.paragraphs.length,
    cjk,
    zh: (full.translations || []).filter(Boolean).length,
    sample: full.paragraphs.slice(0, 4).map((p) => p.slice(0, 70)),
    zhSample: (full.translations || []).slice(0, 4).map((z) => (z || '').slice(0, 30)),
    cache,
  };
}, id);
console.log(JSON.stringify(info, null, 1));
await app.close();

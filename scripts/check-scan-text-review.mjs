// 转出来的正文长什么样
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-text-review');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
const id = await page.evaluate(async (p) => {
  await window.margin.settings.set({ ocrLang: 'eng+chi_sim' });
  const [imported] = await window.margin.readDropped([p]);
  const article = await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
  return article.id;
}, path.resolve('test-pdfs/bilingual-scan.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card').first().click();
await page.waitForSelector('.para', { timeout: 300000 });
await page.waitForTimeout(1000);
const paras = await page.evaluate(async (articleId) => {
  const full = await window.margin.articles.get(articleId);
  return full.paragraphs.map((p) => p.slice(0, 150));
}, id);
console.log(paras.map((p, i) => `[${i}] ${p}`).join('\n'));
await app.close();

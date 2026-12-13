// 纯中文扫描件 → 正文；顺便确认普通文字版 PDF 不会被转
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-cn-body');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
const id = await page.evaluate(async (p) => {
  await window.margin.settings.set({ ocrLang: 'eng+chi_sim' });
  const [imported] = await window.margin.readDropped([p]);
  const article = await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
  return article.id;
}, path.resolve('test-pdfs/cn-scanned.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
const t0 = Date.now();
await page.locator('.card').first().click();
await page.waitForSelector('.para', { timeout: 300000 });
console.log('中文扫描转换', ((Date.now() - t0) / 1000).toFixed(1) + 's');
const info = await page.evaluate(async (articleId) => {
  const full = await window.margin.articles.get(articleId);
  return { kind: full.kind, paras: full.paragraphs.length, zh: (full.translations || []).filter(Boolean).length, sample: full.paragraphs.slice(0, 3).map((p) => p.slice(0, 60)) };
}, id);
console.log(JSON.stringify(info));
await page.screenshot({ path: 'shots/87-scan-cn-body.png', timeout: 60000 });
await app.close();

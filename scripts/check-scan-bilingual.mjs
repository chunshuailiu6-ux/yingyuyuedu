// 双语扫描件：中文行应该落到译文里，变成「一句英文一句中文」
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-bilingual');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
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
const t0 = Date.now();
await page.waitForSelector('.para', { timeout: 300000 });
console.log('转换耗时', ((Date.now() - t0) / 1000).toFixed(1) + 's');
await page.waitForTimeout(1500);
const info = await page.evaluate(async (articleId) => {
  const full = await window.margin.articles.get(articleId);
  const pairs = [...document.querySelectorAll('.para')].slice(0, 5).map((el) => ({
    en: el.querySelector('.sent')?.textContent?.trim().slice(0, 50),
    zh: el.querySelector('.sent-zh')?.textContent?.trim().slice(0, 40),
  }));
  return {
    kind: full.kind,
    paras: full.paragraphs.length,
    zh: (full.translations || []).filter(Boolean).length,
    pairs,
  };
}, id);
console.log(JSON.stringify(info));
await page.screenshot({ path: 'shots/86-scan-body.png', timeout: 60000 });
await app.close();

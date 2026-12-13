// 转成正文后存盘对不对：kind/段落/页数/词数
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-persist');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
const id = await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  const article = await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
  return article.id;
}, path.resolve('test-pdfs/scanned.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card').first().click();
await page.waitForSelector('.para', { timeout: 240000 });
await page.waitForTimeout(1200);
const saved = await page.evaluate(async (articleId) => {
  const full = await window.margin.articles.get(articleId);
  return {
    kind: full.kind,
    paras: full.paragraphs.length,
    chars: full.paragraphs.join('').length,
    first: full.paragraphs[0],
    second: full.paragraphs[1]?.slice(0, 90),
    wordCount: full.wordCount,
    pages: full.pages,
    pdfFile: full.pdfFile,
    lastPara: full.paragraphs[full.paragraphs.length - 1].slice(0, 90),
  };
}, id);
console.log('存盘', JSON.stringify(saved));
// 重新打开应该秒进正文
await page.locator('.icon-btn[title="返回书架"]').click();
await page.waitForTimeout(600);
const t0 = Date.now();
await page.locator('.card').first().click();
await page.waitForSelector('.para', { timeout: 20000 });
console.log('重开', ((Date.now() - t0) / 1000).toFixed(1) + 's', '段落', await page.evaluate(() => document.querySelectorAll('.para').length));
await app.close();

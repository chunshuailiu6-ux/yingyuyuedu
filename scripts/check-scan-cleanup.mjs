// 删文章要连 OCR 缓存一起清掉
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-cleanup');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
const id = await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  const article = await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
  return article.id;
}, path.resolve('test-pdfs/scanned.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-run-ocr', { timeout: 120000 });
const cacheFile = path.join(PROFILE, 'data', 'ocr', `${id}.json`);
console.log('识别后缓存存在:', fs.existsSync(cacheFile));
await page.locator('.icon-btn[title="返回书架"]').click();
await page.waitForTimeout(600);
await page.evaluate(async (articleId) => { await window.margin.articles.remove(articleId); }, id);
await page.waitForTimeout(800);
console.log('删除后缓存存在:', fs.existsSync(cacheFile), 'pdf:', fs.readdirSync(path.join(PROFILE, 'data', 'pdfs')).length);
await app.close();

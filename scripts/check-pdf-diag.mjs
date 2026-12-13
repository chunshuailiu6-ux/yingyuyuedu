// 诊断 PDF 视图为什么没渲染出来
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-diag');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('console', (msg) => console.log('[console]', msg.type(), msg.text().slice(0, 300)));
page.on('pageerror', (err) => console.log('[pageerror]', err.message.slice(0, 300)));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(1000);

const file = path.resolve('test-pdfs/print-article.pdf');
await page.evaluate(async (pdfPath) => {
  const [imported] = await window.margin.readDropped([pdfPath]);
  await window.margin.articles.create({
    title: imported.title,
    paragraphs: imported.paragraphs,
    source: imported.name,
    pages: imported.pages,
    kind: imported.kind,
    pdfFile: imported.pdfFile,
  });
}, file);

await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(4000);

const info = await page.evaluate(async () => {
  const list = await window.margin.articles.list();
  const id = list[0].id;
  const payload = await window.margin.pdfData(id);
  return {
    pdfReader: Boolean(document.querySelector('.pdf-reader')),
    errorText: document.querySelector('.pdf-error')?.textContent?.slice(0, 200) || null,
    loadingText: document.querySelector('.pdf-loading')?.textContent || null,
    pages: document.querySelectorAll('.pdf-page').length,
    payload: payload ? { hasData: Boolean(payload.data), size: payload.size, name: payload.name, error: payload.error, ctor: payload.data ? payload.data.constructor.name : null } : null,
  };
});
console.log('诊断:', JSON.stringify(info, null, 0));
await app.close();

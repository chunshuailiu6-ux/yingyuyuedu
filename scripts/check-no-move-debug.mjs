import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('no-move-debug');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (p) => {
  const [pdf] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: pdf.title, paragraphs: pdf.paragraphs, source: pdf.name, pages: pdf.pages, kind: pdf.kind, pdfFile: pdf.pdfFile });
}, path.resolve('test-pdfs/print-article.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2600);
await page.evaluate(() => { const el = document.querySelector('.reader-scroll'); el.scrollTop = Math.round(el.scrollHeight * 0.35); });
await page.waitForTimeout(900);

await page.evaluate(() => {
  window.__trace = [];
  const el = document.querySelector('.reader-scroll');
  const root = document.querySelector('.pdf-reader');
  const push = (tag) => window.__trace.push({ tag, t: performance.now() | 0, top: Math.round(el.scrollTop), scale: root.dataset.scale, w: root.dataset.width });
  el.addEventListener('scroll', () => push('scroll'));
  new MutationObserver(() => push('mut')).observe(root, { attributes: true, attributeFilter: ['data-scale', 'data-width'] });
  push('before');
});
await page.locator('.icon-btn[title="翻译 / 收藏 / 笔记面板"]').click();
await page.waitForTimeout(1200);
const trace = await page.evaluate(() => window.__trace.slice(0, 40));
console.log(JSON.stringify(trace));
await app.close();

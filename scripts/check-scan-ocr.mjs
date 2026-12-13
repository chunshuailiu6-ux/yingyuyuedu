// 扫描件（纯图片 PDF）：自动 OCR，铺透明文字后能选中、查词
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-ocr');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200)); });
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);

const created = await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  const article = await window.margin.articles.create({
    title: imported.title, paragraphs: imported.paragraphs, source: imported.name,
    pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile,
  });
  return { id: article.id, kind: imported.kind, pages: imported.pages, paragraphs: imported.paragraphs.length };
}, path.resolve('test-pdfs/scanned.pdf'));
console.log('导入:', JSON.stringify(created));

await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();

const badge = await page.waitForSelector('.pdf-ocr-badge', { timeout: 15000 }).then((el) => el.textContent()).catch(() => null);
console.log('状态条:', JSON.stringify(badge));
await page.waitForSelector('.pdf-run-ocr', { timeout: 90000 });
const info = await page.evaluate(() => {
  const layer = document.querySelector('.pdf-run-ocr');
  const words = [...layer.querySelectorAll('.pdf-run-ocr')];
  const first = words[0];
  const r = first.getBoundingClientRect();
  return {
    words: words.length,
    text0: layer.textContent.slice(0, 90),
    firstBox: { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    canvases: document.querySelectorAll('.pdf-page canvas').length,
    badges: [...document.querySelectorAll('.pdf-ocr-badge')].map((b) => b.textContent),
  };
});
console.log('识别结果:', JSON.stringify(info));
await app.close();

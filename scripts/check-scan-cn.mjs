// 中文扫描件：切到「中英」再识别
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-cn');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (p) => {
  await window.margin.settings.set({ ocrLang: 'eng+chi_sim' });
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, path.resolve('test-pdfs/cn-scanned.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
const t0 = Date.now();
const ok = await page.waitForSelector('.pdf-ocr', { timeout: 240000 }).then(() => true).catch(() => false);
const info = await page.evaluate(() => ({
  words: document.querySelectorAll('.pdf-ocr .pdf-ocr-word').length,
  text: document.querySelector('.pdf-ocr')?.textContent?.slice(0, 120) || null,
  badge: [...document.querySelectorAll('.pdf-ocr-badge')].map((b) => b.textContent),
}));
console.log('中文扫描件:', ok, ((Date.now() - t0) / 1000).toFixed(1) + 's', JSON.stringify(info));
await page.screenshot({ path: 'shots/79-scan-cn.png', timeout: 60000 });
await app.close();

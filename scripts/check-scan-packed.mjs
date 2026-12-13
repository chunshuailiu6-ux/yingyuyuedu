// 打包后（asar + 外置语言包）扫描件能不能识别
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-scan-installed');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 90000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200)); });
await page.waitForSelector('.rail', { timeout: 30000 });
await page.waitForTimeout(1200);
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, path.resolve('test-pdfs/scanned.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 30000 });
await page.locator('.card').first().click();
const t0 = Date.now();
const ok = await page.waitForSelector('.pdf-ocr', { timeout: 180000 }).then(() => true).catch(() => false);
const info = await page.evaluate(() => ({
  words: document.querySelectorAll('.pdf-ocr .pdf-ocr-word').length,
  text: document.querySelector('.pdf-ocr')?.textContent?.slice(0, 80) || null,
  badge: [...document.querySelectorAll('.pdf-ocr-badge')].map((b) => b.textContent),
}));
console.log('打包版识别:', ok, ((Date.now() - t0) / 1000).toFixed(1) + 's', JSON.stringify(info));
const tess = path.join(profile, 'tessdata');
console.log('语言包已落地:', fs.existsSync(path.join(tess, 'eng.traineddata.gz')));
await app.close();

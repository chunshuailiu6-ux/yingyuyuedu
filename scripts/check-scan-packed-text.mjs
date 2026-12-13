// 打包版：扫描件打开后是否直接变成正文
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-scan-installed-text');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 90000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.rail', { timeout: 30000 });
await page.waitForTimeout(1200);
await page.evaluate(async (p) => {
  await window.margin.settings.set({ ocrLang: 'eng+chi_sim' });
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, path.resolve('test-pdfs/bilingual-scan.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 30000 });
await page.locator('.card').first().click();
const t0 = Date.now();
const ok = await page.waitForSelector('.para', { timeout: 240000 }).then(() => true).catch(() => false);
const info = await page.evaluate(() => {
  const paras = [...document.querySelectorAll('.para')];
  return {
    paras: paras.length,
    first: paras[0]?.querySelector('.sent')?.textContent?.trim().slice(0, 60),
    zh: paras[0]?.querySelector('.sent-zh')?.textContent?.trim().slice(0, 30) || null,
    zhCount: document.querySelectorAll('.sent-zh').length,
    pdfPages: document.querySelectorAll('.pdf-page').length,
    fontSize: paras[0] ? getComputedStyle(paras[0].querySelector('.sent')).fontSize : null,
  };
});
console.log('打包版转正文:', ok, ((Date.now() - t0) / 1000).toFixed(1) + 's', JSON.stringify(info));
await app.close();

// 打包版：真试卷（扫描图 + 文字层）打开就是正文，没有页框、没有画布、没有页数
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-exam-installed');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
const source = path.join(process.env.APPDATA, 'Margin', 'data', 'pdfs', 'c73c5e67-9378-4484-870d-fe180bf2a637.pdf');
const copy = path.join(os.tmpdir(), 'exam-installed-check.pdf');
fs.copyFileSync(source, copy);

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 90000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.rail', { timeout: 30000 });
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.name.replace(/\.pdf$/i, ''), paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, copy);
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 30000 });
console.log('卡片:', await page.evaluate(() => document.querySelector('.card-meta')?.textContent?.trim()));
const t0 = Date.now();
await page.locator('.card').first().click();
const ok = await page.waitForSelector('.para', { timeout: 180000 }).then(() => true).catch(() => false);
await page.waitForTimeout(1200);
const info = await page.evaluate(() => {
  const paras = [...document.querySelectorAll('.para')];
  const st = paras[0] ? getComputedStyle(paras[0].querySelector('.sent')) : null;
  return {
    paras: paras.length,
    fontSize: st?.fontSize, lineHeight: st?.lineHeight, align: st?.textAlign,
    pdfPages: document.querySelectorAll('.pdf-page').length,
    canvases: document.querySelectorAll('canvas').length,
    sub: document.querySelector('.reader-sub')?.textContent?.trim(),
    title: document.querySelector('.reader-title')?.textContent?.trim(),
    firstSent: paras[3]?.querySelector('.sent')?.textContent?.trim().slice(0, 60),
  };
});
console.log('打包版转正文:', ok, ((Date.now() - t0) / 1000).toFixed(1) + 's', JSON.stringify(info));
await page.screenshot({ path: 'shots/89-installed-exam-body.png', timeout: 60000 });
await app.close();

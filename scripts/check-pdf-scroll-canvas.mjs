// 15 页试卷滚动一遍：位图按需保留（前后两页），滚回来会补画，不出现空白页
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const source = path.join(process.env.APPDATA, 'Margin', 'data', 'pdfs', 'c73c5e67-9378-4484-870d-fe180bf2a637.pdf');
const copy = path.join(os.tmpdir(), 'exam-scroll.pdf');
fs.copyFileSync(source, copy);
const PROFILE = prepareProfile('pdf-scroll-canvas');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
await page.waitForSelector('.rail', { timeout: 25000 });
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({
    title: imported.name.replace(/\.pdf$/i, ''),
    paragraphs: imported.paragraphs,
    source: imported.name,
    pages: imported.pages,
    kind: imported.kind,
    pdfFile: imported.pdfFile,
  });
}, copy);
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1500, 1000);
  win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-run', { timeout: 120000 });
await page.waitForTimeout(2000);

const samples = [];
const height = await page.evaluate(() => document.querySelector('.pdf-scroll').scrollHeight);
for (let y = 0; y <= height; y += 1500) {
  await page.evaluate((top) => {
    document.querySelector('.pdf-scroll').scrollTop = top;
  }, y);
  await page.waitForTimeout(900);
  samples.push(
    await page.evaluate(() => ({
      canvases: document.querySelectorAll('.pdf-scroll canvas').length,
      blank: [...document.querySelectorAll('.pdf-page')].filter((el) => el.offsetHeight > 0 && !el.querySelector('canvas')).length,
      page: Number(document.querySelector('.pdf-page-num')?.textContent || 0),
      mem: Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576),
    }))
  );
}
console.log('滚动采样:', JSON.stringify(samples));

// 回到第一页：应重新画出位图
await page.evaluate(() => {
  document.querySelector('.pdf-scroll').scrollTop = 0;
});
await page.waitForTimeout(1600);
console.log(
  '回到顶部:',
  JSON.stringify(
    await page.evaluate(() => ({
      canvases: document.querySelectorAll('.pdf-scroll canvas').length,
      firstHasCanvas: Boolean(document.querySelector('.pdf-page[data-page="0"] canvas')),
      runs: document.querySelectorAll('.pdf-run').length,
      mem: Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576),
    }))
  )
);
await page.screenshot({ path: 'shots/103-pdf-scroll.png', timeout: 60000 });
await app.close();

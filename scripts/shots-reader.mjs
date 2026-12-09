import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;

// 独立 profile，绝不动真实数据
const PROFILE = prepareProfile('shots');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);

await app.evaluate(async ({ dialog }, filePath) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
}, path.resolve('test-pdfs/bilingual.pdf'));

await page.locator('.rail .btn-primary').click();
await page.waitForSelector('.modal', { timeout: 8000 });
await page.locator('.tab-row button:has-text("从文件导入")').click();
await page.locator('.modal button:has-text("选择文件")').click();
await page.waitForSelector('.article-body .sent', { timeout: 20000 });
await page.waitForTimeout(2500);

const stats = await page.evaluate(() => ({
  sentences: document.querySelectorAll('.sent').length,
  zh: document.querySelectorAll('.sent-zh').length,
  filled: Array.from(document.querySelectorAll('.sent-zh')).filter((el) => el.textContent.trim()).length,
  paged: document.querySelector('.reader-scroll').classList.contains('is-paged'),
}));
console.log('stats:', JSON.stringify(stats));
await page.screenshot({ path: 'shots/34-bilingual-reader.png', timeout: 40000 });
console.log('shot 34');

await page.locator('.reader-top .icon-btn[title="排版"]').click();
await page.waitForSelector('.prefs', { timeout: 5000 });
await page.waitForTimeout(400);
await page.screenshot({ path: 'shots/35-bilingual-prefs.png', timeout: 40000 });
console.log('shot 35');
await page.locator('.prefs .prefs-foot .mini-btn').click();

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1920, 1080));
await page.waitForTimeout(2500);
const wide = await page.evaluate(() => ({
  paged: document.querySelector('.reader-scroll').classList.contains('is-paged'),
  scrollW: document.querySelector('.reader-scroll').scrollWidth,
  clientW: document.querySelector('.reader-scroll').clientWidth,
  cols: (() => {
    const xs = new Set();
    document.querySelectorAll('.sent').forEach((s) => xs.add(Math.round(s.getBoundingClientRect().x)));
    return xs.size;
  })(),
}));
console.log('wide:', JSON.stringify(wide));
await page.screenshot({ path: 'shots/36-two-column.png', timeout: 40000 });
console.log('shot 36');
await app.close();

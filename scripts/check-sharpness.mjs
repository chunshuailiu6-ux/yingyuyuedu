// 对比「上下滚动」和「两栏翻页」两种模式的文字清晰度。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('sharp');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (txt) => {
  const files = await window.margin.readDropped([txt]);
  for (const file of files) {
    const paragraphs = file.paragraphs || String(file.text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    await window.margin.articles.create({ title: paragraphs[0].slice(0, 40), paragraphs, source: 'probe' });
  }
}, path.resolve('test-pdfs/long-article.txt'));

await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1920, 1080);
  win.center();
});
await page.waitForTimeout(500);
fs.mkdirSync('shots/sharp', { recursive: true });

const open = async () => {
  await page.reload();
  await page.waitForSelector('.card', { timeout: 20000 });
  await page.locator('.card').first().click();
  await page.waitForSelector('.reader-scroll', { timeout: 20000 });
  await page.waitForTimeout(2800);
};

await open();
// 截正文里固定的一块（第一栏前两行）
const clip = { x: 500, y: 260, width: 520, height: 240 };
await page.screenshot({ path: 'shots/sharp/scroll.png', clip, timeout: 30000 });
console.log('scroll transform:', await page.evaluate(() => getComputedStyle(document.querySelector('.article')).transform));

await page.evaluate(async () => {
  await window.margin.settings.set({ layout: 'paged' });
});
await open();
await page.screenshot({ path: 'shots/sharp/paged.png', clip, timeout: 30000 });
console.log('paged transform:', await page.evaluate(() => getComputedStyle(document.querySelector('.article')).transform));

await app.close();

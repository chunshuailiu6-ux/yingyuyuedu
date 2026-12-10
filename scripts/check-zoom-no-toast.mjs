// 缩放时不应该再弹「字号 N 像素」提示，但字号仍要变。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('notoast');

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
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForSelector('.reader-scroll', { timeout: 20000 });
await page.waitForTimeout(2600);

const toastCount = () => page.evaluate(() => document.querySelectorAll('.toast, .toast-stack > *').length);

await page.mouse.move(960, 600);
await page.keyboard.down('Control');
await page.mouse.wheel(0, -120);
await page.keyboard.up('Control');
await page.waitForTimeout(350);
const t1 = await toastCount();
const s1 = await page.evaluate(() => getComputedStyle(document.querySelector('.article-body .sent')).fontSize);

await page.keyboard.down('Control');
await page.mouse.wheel(0, -120);
await page.keyboard.up('Control');
await page.waitForTimeout(350);
const t2 = await toastCount();
const s2 = await page.evaluate(() => getComputedStyle(document.querySelector('.article-body .sent')).fontSize);

console.log(JSON.stringify({ 滚一次_字号: s1, 提示数: t1, 滚两次_字号: s2, 提示数2: t2 }));

// Ctrl+0 也不该弹提示
await page.keyboard.down('Control');
await page.keyboard.press('0');
await page.keyboard.up('Control');
await page.waitForTimeout(350);
console.log(JSON.stringify({ 归零_字号: await page.evaluate(() => getComputedStyle(document.querySelector('.article-body .sent')).fontSize), 提示数: await toastCount() }));
await app.close();

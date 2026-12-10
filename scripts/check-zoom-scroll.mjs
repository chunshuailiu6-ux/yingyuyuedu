// 确认加了缩放逻辑后，普通滚轮仍然正常上下滚动。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('zoomscroll');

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

const read = () =>
  page.evaluate(() => {
    const s = document.querySelector('.reader-scroll');
    const at = document.elementFromPoint(960, 600);
    return {
      scrollTop: Math.round(s.scrollTop),
      fontSize: getComputedStyle(document.querySelector('.article-body .sent')).fontSize,
      under: at ? `${at.tagName}.${at.className}` : null,
    };
  });

await page.mouse.move(960, 600);
console.log('起始:', JSON.stringify(await read()));
await page.mouse.wheel(0, 300);
await page.waitForTimeout(450);
console.log('普通滚轮 300:', JSON.stringify(await read()));
await page.mouse.wheel(0, 300);
await page.waitForTimeout(450);
console.log('再来一次:', JSON.stringify(await read()));

// 缩放之后普通滚轮还灵不灵
await page.keyboard.down('Control');
await page.mouse.wheel(0, -120);
await page.keyboard.up('Control');
await page.waitForTimeout(600);
console.log('放大一档后:', JSON.stringify(await read()));
await page.mouse.wheel(0, 400);
await page.waitForTimeout(450);
console.log('放大后再滚:', JSON.stringify(await read()));
await app.close();

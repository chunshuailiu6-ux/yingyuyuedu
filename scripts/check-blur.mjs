// 查「字变模糊」：对比翻页层（translate3d + will-change）和整数像素平移的清晰度。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('blur');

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
await page.waitForTimeout(3000);

// 翻到第二页，让 transform 变成一个真实的小数值
await page.mouse.move(1000, 600);
await page.mouse.wheel(0, 120);
await page.waitForTimeout(700);

const state = () =>
  page.evaluate(() => {
    const art = document.querySelector('.article');
    const cs = getComputedStyle(art);
    return {
      transform: cs.transform,
      willChange: cs.willChange,
      backface: cs.backfaceVisibility,
      dpr: window.devicePixelRatio,
    };
  });

fs.mkdirSync('shots/blur', { recursive: true });
const clip = { x: 300, y: 200, width: 520, height: 260 };

console.log('A 现状:', JSON.stringify(await state()));
await page.screenshot({ path: 'shots/blur/a-current.png', clip, timeout: 30000 });

// B：去掉 will-change，保留原样 translate3d
await page.addStyleTag({ content: '.reader-scroll.is-paged .article{will-change:auto !important}' });
await page.waitForTimeout(500);
console.log('B 无 will-change:', JSON.stringify(await state()));
await page.screenshot({ path: 'shots/blur/b-no-willchange.png', clip, timeout: 30000 });

// C：把 transform 取整到整数像素
await page.evaluate(() => {
  const art = document.querySelector('.article');
  const m = getComputedStyle(art).transform.match(/matrix\(1, 0, 0, 1, (-?[\d.]+), 0\)/);
  const shift = m ? parseFloat(m[1]) : 0;
  art.style.transform = `translate3d(${Math.round(shift)}px, 0, 0)`;
  art.dataset.blurTest = String(shift);
});
await page.waitForTimeout(500);
console.log('C 整数平移:', JSON.stringify(await state()));
await page.screenshot({ path: 'shots/blur/c-rounded.png', clip, timeout: 30000 });

// D：不用合成层，改用相对定位（保持整数像素）
await page.evaluate(() => {
  const art = document.querySelector('.article');
  const shift = parseFloat(art.dataset.blurTest || '0');
  art.style.transform = 'none';
  art.style.position = 'relative';
  art.style.left = `${-Math.round(shift)}px`;
});
await page.waitForTimeout(600);
console.log('D 定位平移:', JSON.stringify(await state()));
await page.screenshot({ path: 'shots/blur/d-left.png', clip, timeout: 30000 });

await app.close();

// 逐项定位「字变模糊」：will-change / 小数位移 / -webkit-font-smoothing
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('blur2');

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
await page.mouse.move(1000, 600);
await page.mouse.wheel(0, 120);
await page.waitForTimeout(800);

fs.mkdirSync('shots/blur2', { recursive: true });
const clip = { x: 300, y: 200, width: 520, height: 260 };
const shot = async (name) => {
  await page.waitForTimeout(450);
  await page.screenshot({ path: `shots/blur2/${name}.png`, clip, timeout: 30000 });
  const info = await page.evaluate(() => {
    const art = document.querySelector('.article');
    const cs = getComputedStyle(art);
    return {
      transform: cs.transform,
      willChange: cs.willChange,
      smoothing: getComputedStyle(document.body).webkitFontSmoothing,
      dpr: window.devicePixelRatio,
    };
  });
  console.log(name, JSON.stringify(info));
};

await shot('a-baseline');

// B：只去掉 will-change
await page.addStyleTag({ content: '.reader-scroll.is-paged .article{will-change:auto !important}' });
await shot('b-no-willchange');

// C：再把位移对齐到物理像素（dpr 1.25 -> 0.8 的整数倍），用 2D translateX
await page.evaluate(() => {
  const art = document.querySelector('.article');
  const m = getComputedStyle(art).transform.match(/matrix\(1, 0, 0, 1, (-?[\d.]+), 0\)/);
  const shift = m ? parseFloat(m[1]) : 0;
  const dpr = window.devicePixelRatio || 1;
  const aligned = Math.round(shift * dpr) / dpr;
  art.style.transform = `translateX(${aligned}px)`;
});
await shot('c-aligned');

// D：再加回 -webkit-font-smoothing 默认（次像素渲染）
await page.addStyleTag({ content: 'body, .article-body, .article{ -webkit-font-smoothing: auto !important }' });
await shot('d-smoothing-auto');

// E：只看 font-smoothing（恢复原来的 will-change + 小数位移，smoothing 保持 auto）
await page.addStyleTag({ content: '.reader-scroll.is-paged .article{will-change:transform !important}' });
await page.evaluate(() => {
  const art = document.querySelector('.article');
  art.style.transform = '';
});
await shot('e-smoothing-only');

// F：什么都不动，仅 smoothing auto（对照原始）
await page.addStyleTag({ content: '.article-body .sent{ letter-spacing: 0.002em }' });
await shot('f-extra');

await app.close();

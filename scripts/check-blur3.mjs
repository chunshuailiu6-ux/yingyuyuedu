// 严格控制变量：同一段文字、同一位移，只切换 will-change / font-smoothing / 对齐方式。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('blur3');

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

// 固定在第 1 页（transform 0），只动渲染设置；用 .article 的 margin-left 做一个固定的小数位移
fs.mkdirSync('shots/blur3', { recursive: true });
const clip = { x: 300, y: 200, width: 520, height: 260 };

const setup = async (css, offset) => {
  await page.evaluate(
    ({ css, offset }) => {
      document.getElementById('blur-probe')?.remove();
      const style = document.createElement('style');
      style.id = 'blur-probe';
      style.textContent = css;
      document.head.appendChild(style);
      const art = document.querySelector('.article');
      art.style.transition = 'none';
      art.style.transform = offset === null ? '' : `translateX(${offset}px)`;
      art.style.willChange = offset === null ? '' : '';
    },
    { css, offset }
  );
  await page.waitForTimeout(700);
};

const shoot = async (name) => {
  await page.screenshot({ path: `shots/blur3/${name}.png`, clip, timeout: 30000 });
  const info = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('.article'));
    return { t: cs.transform, wc: cs.willChange, sm: getComputedStyle(document.querySelector('.article-body')).webkitFontSmoothing };
  });
  console.log(name, JSON.stringify(info));
};

const OFF = -1573.2;

await setup('', OFF);
await page.addStyleTag({ content: '.article{will-change:transform !important}' });
await shoot('a-layer-fractional');

await setup('.article{will-change:auto !important}', OFF);
await shoot('b-nolayer-fractional');

await setup('.article{will-change:auto !important} body{-webkit-font-smoothing:auto !important}', OFF);
await shoot('c-nolayer-fractional-smoothing-auto');

await setup('.article{will-change:auto !important} body{-webkit-font-smoothing:auto !important}', -1572.8);
await shoot('d-nolayer-aligned');

await setup('.article{will-change:transform !important} body{-webkit-font-smoothing:auto !important}', -1572.8);
await shoot('e-layer-aligned-smoothing-auto');

await setup('.article{will-change:auto !important} body{-webkit-font-smoothing:antialiased !important}', -1572.8);
await shoot('f-nolayer-aligned-antialiased');

await app.close();

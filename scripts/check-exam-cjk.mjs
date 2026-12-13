// 中文行的文字不能被补空格切开，宽度也要靠字距贴回去
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('exam-cjk');
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(PROFILE, 'data'), { recursive: true });

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
await page.locator('.card').first().click();
await page.waitForTimeout(4000);

const info = await page.evaluate(() => {
  const lines = [...document.querySelectorAll('.pdf-line')];
  const cjk = lines.filter((el) => /[\u4e00-\u9fff]/.test(el.textContent || ''));
  const sample = cjk.slice(0, 6).map((el) => {
    const cs = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return {
      text: el.textContent.slice(0, 32),
      faded: /[一-鿿] [一-鿿]/.test(el.textContent || ''),
      letterSpacing: cs.letterSpacing,
      wordSpacing: cs.wordSpacing,
      width: Math.round(box.width),
      target: Number(el.dataset.w),
    };
  });
  const latin = lines.find((el) => /[a-z]{3}/.test(el.textContent || ''));
  return {
    cjkCount: cjk.length,
    sample,
    latinSample: latin ? { text: latin.textContent.slice(0, 40), wordSpacing: getComputedStyle(latin).wordSpacing, width: Math.round(latin.getBoundingClientRect().width), target: Number(latin.dataset.w) } : null,
  };
});
console.log(JSON.stringify(info, null, 1).slice(0, 2200));
await page.screenshot({ path: 'shots/76-exam-cjk.png', timeout: 30000 });
await app.close();

// 加宽字距的中文标题：去掉空格后要靠字距补回原宽度
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('exam-title-fit');
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(PROFILE, 'data'), { recursive: true });

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
await page.locator('.card').first().click();
await page.waitForTimeout(4000);
const info = await page.evaluate(() => {
  const lines = [...document.querySelectorAll('.pdf-line')];
  const picked = lines.filter((el) => /^(2020年|绝密|英语|（科目)/.test(el.textContent || ''));
  return picked.map((el) => {
    const cs = getComputedStyle(el);
    const w = el.getBoundingClientRect().width;
    return {
      text: el.textContent,
      letterSpacing: cs.letterSpacing,
      scaleX: cs.transform,
      width: Math.round(w),
      target: Number(el.dataset.w),
      diff: Math.round(w - Number(el.dataset.w)),
    };
  });
});
console.log(JSON.stringify(info, null, 1));
await app.close();

// 缩放比例的分布 + 跨块选中复制出来的文字是否带空格
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('runs-stats');
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(PROFILE, 'data'), { recursive: true });
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
await page.locator('.card', { hasText: '2024' }).first().click();
await page.waitForTimeout(4500);
await page.evaluate(() => [...document.querySelectorAll('.pdf-page')][1]?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(4000);
const stats = await page.evaluate(() => {
  const host = [...document.querySelectorAll('.pdf-page')][1];
  const ratios = [];
  for (const el of host.querySelectorAll('.pdf-run')) {
    const m = /scaleX\(([\d.]+)\)/.exec(getComputedStyle(el).transform || '');
    const t = Number(el.dataset.w || 0);
    const w = el.getBoundingClientRect().width;
    if (m) ratios.push(Number(m[1]));
    else if (t > 1 && w > 1) ratios.push(+(t / w).toFixed(3));
  }
  ratios.sort((a, b) => a - b);
  const q = (p) => ratios[Math.min(ratios.length - 1, Math.floor(ratios.length * p))];
  // 选中第 1 行（Section I Use of English …）的几块，看复制出来的文
  const runs = [...host.querySelectorAll('.pdf-run')].slice(0, 8);
  const range = document.createRange();
  range.setStart(runs[0].firstChild, 0);
  range.setEnd(runs[runs.length - 1].firstChild, runs[runs.length - 1].textContent.length);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  return { count: ratios.length, min: q(0.02), mid: q(0.5), max: q(0.98), copied: sel.toString() };
});
console.log(JSON.stringify(stats));
await app.close();

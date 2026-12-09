// 检查每一屏的第一栏是否和上一屏的最后一栏重复（用户报的“有一页重复”）。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('paged-repeat');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(1000);

// 先用自带示例文章（就是用户看到“重复”的那种短文章）
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1920, 1080));
await page.waitForTimeout(700);
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });

const inspect = () =>
  page.evaluate(() => {
    const scroller = document.querySelector('.reader-scroll');
    const view = scroller.getBoundingClientRect();
    const article = document.querySelector('.article');
    const padL = parseFloat(getComputedStyle(article).paddingLeft);
    const left = view.left + padL;
    const right = view.left + scroller.clientWidth - padL;
    // 这一屏里每一栏的开头文字
    const columns = new Map();
    for (const el of document.querySelectorAll('.article-body p.sent')) {
      const b = el.getBoundingClientRect();
      if (!b.width && !b.height) continue;
      if (b.right <= left || b.left >= right) continue;
      const key = Math.round(b.left);
      if (!columns.has(key)) columns.set(key, (el.textContent || '').trim().slice(0, 26));
    }
    const ordered = [...columns.entries()].sort((a, b) => a[0] - b[0]).map(([, text]) => text);
    return {
      label: [...document.querySelectorAll('.reader-sub span')].map((s) => s.textContent).join(' '),
      transform: getComputedStyle(article).transform,
      columns: ordered,
      blankRight: (() => {
        const rightMost = Math.max(
          ...[...document.querySelectorAll('.article-body p.sent, .article-end')].map((el) => el.getBoundingClientRect().right)
        );
        return Math.round(right - rightMost);
      })(),
    };
  });

const seen = [];
await page.locator('.card').first().click();
await page.waitForTimeout(2600);
let shots = 0;
for (let i = 0; i < 12; i += 1) {
  const s = await inspect();
  seen.push({ page: s.label.match(/第 (\d+) \/ (\d+) 页/)?.[0] || '单栏', transform: s.transform, first: s.columns[0], all: s.columns });
  const total = Number(s.label.match(/\/ (\d+) 页/)?.[1] || 0);
  if (total && shots >= total) break;
  await page.mouse.move(960, 540);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(400);
  shots += 1;
}

console.log(JSON.stringify(seen, null, 1));
const flat = seen.flatMap((s) => s.all);
const dup = flat.filter((text, i) => flat.indexOf(text) !== i);
console.log('重复出现的栏首句:', JSON.stringify(dup));
await app.close();

// 同一行相邻块有没有互相压住（我们的字体比 PDF 宽太多时会压）
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('runs-overlap');
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(PROFILE, 'data'), { recursive: true });
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
await page.locator('.card', { hasText: 'Section' }).first().click();
await page.waitForTimeout(4500);
const out = [];
for (const pageIndex of [0, 1, 2]) {
  await page.evaluate((i) => [...document.querySelectorAll('.pdf-page')][i]?.scrollIntoView({ block: 'start' }), pageIndex);
  await page.waitForTimeout(3500);
  const info = await page.evaluate((i) => {
    const host = [...document.querySelectorAll('.pdf-page')][i];
    const runs = [...host.querySelectorAll('.pdf-run')].map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, size: parseFloat(getComputedStyle(el).fontSize), text: el.textContent };
    });
    let overlap = 0;
    const worst = [];
    for (let a = 0; a < runs.length; a += 1) {
      for (let b = a + 1; b < runs.length; b += 1) {
        const x = Math.min(runs[a].right, runs[b].right) - Math.max(runs[a].left, runs[b].left);
        const y = Math.min(runs[a].bottom, runs[b].bottom) - Math.max(runs[a].top, runs[b].top);
        if (x > 2 && y > runs[a].size * 0.4) {
          overlap += 1;
          if (worst.length < 4) worst.push([runs[a].text.slice(0, 14), runs[b].text.slice(0, 14), Math.round(x)]);
        }
      }
    }
    return { runs: runs.length, overlap, worst };
  }, pageIndex);
  out.push({ pageIndex, ...info });
}
console.log(JSON.stringify(out));
await app.close();

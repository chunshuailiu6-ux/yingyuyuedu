// 2024 试卷（GBK CMap）现在按真文字排：看每行有没有溢出、字距有没有被硬撑
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('exam2024-fit');
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(PROFILE, 'data'), { recursive: true });
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
await page.locator('.card', { hasText: '2024' }).first().click();
await page.waitForTimeout(6000);
const info = await page.evaluate(() => {
  const out = [];
  for (const el of [...document.querySelectorAll('.pdf-page')].slice(0, 3)) {
    const pageRect = el.getBoundingClientRect();
    const lines = [...el.querySelectorAll('.pdf-line')];
    let overflow = 0;
    let maxRight = 0;
    for (const line of lines) {
      const r = line.getBoundingClientRect();
      const right = r.left + line.scrollWidth;
      if (right > pageRect.right + 1) overflow += 1;
      maxRight = Math.max(maxRight, Math.round(right - pageRect.left));
    }
    const first = lines[0];
    out.push({
      page: el.dataset.page,
      lines: lines.length,
      overflow,
      pageWidth: Math.round(pageRect.width),
      maxRight,
      letterSpacing: first ? getComputedStyle(first).letterSpacing : null,
      text: (el.querySelector('.pdf-lines')?.textContent || '').slice(0, 46),
    });
  }
  return { canvases: document.querySelectorAll('.pdf-page canvas').length, out };
});
console.log(JSON.stringify(info));
await page.screenshot({ path: 'shots/80-exam2024-text.png', timeout: 60000 });
await app.close();

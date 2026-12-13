// 复制出来的文字顺序对不对（标题、正文各取一段）
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('copy-order');
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(PROFILE, 'data'), { recursive: true });
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
for (const title of ['Section', '2024']) {
  await page.locator('.card', { hasText: title }).first().click();
  await page.waitForTimeout(4000);
  const info = await page.evaluate(() => {
    const host = document.querySelector('.pdf-page');
    const text = (host.querySelector('.pdf-lines')?.textContent || '').replace(/\u00A0/g, ' ');
    const runs = [...host.querySelectorAll('.pdf-run')].slice(0, 8);
    const range = document.createRange();
    range.setStart(runs[0].firstChild, 0);
    range.setEnd(runs[runs.length - 1].firstChild, runs[runs.length - 1].textContent.length);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return { head: text.slice(0, 70), copied: sel.toString().slice(0, 70) };
  });
  console.log(title, JSON.stringify(info));
  await page.locator('.icon-btn[title="返回书架"]').click();
  await page.waitForTimeout(700);
}
await app.close();

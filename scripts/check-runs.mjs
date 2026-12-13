// 改成按文字块摆之后：位置精度、字距被撑的最大值、选中效果
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('runs-check');
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(PROFILE, 'data'), { recursive: true });
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
await page.locator('.card', { hasText: '2024' }).first().click();
await page.waitForTimeout(5000);
await page.evaluate(() => [...document.querySelectorAll('.pdf-page')][2]?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(4000);
const info = await page.evaluate(() => {
  const host = [...document.querySelectorAll('.pdf-page')][2];
  const hostRect = host.getBoundingClientRect();
  const runs = [...host.querySelectorAll('.pdf-run')];
  let worstWord = 0;
  let worstLetter = 0;
  let scaled = 0;
  let miss = 0;
  let overflow = 0;
  for (const el of runs) {
    const cs = getComputedStyle(el);
    const word = Math.abs(parseFloat(cs.wordSpacing) || 0);
    const letter = Math.abs(parseFloat(cs.letterSpacing) || 0);
    worstWord = Math.max(worstWord, word);
    worstLetter = Math.max(worstLetter, letter);
    if (cs.transform !== 'none') scaled += 1;
    const target = Number(el.dataset.w || 0);
    if (target && Math.abs(el.getBoundingClientRect().width - target) > 2) miss += 1;
    if (el.getBoundingClientRect().right > hostRect.right + 1) overflow += 1;
  }
  const sample = runs.slice(0, 12).map((el) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left - hostRect.left), y: Math.round(r.top - hostRect.top), w: Math.round(r.width), text: el.textContent.slice(0, 24) };
  });
  return { runs: runs.length, worstWord: +worstWord.toFixed(1), worstLetter: +worstLetter.toFixed(1), scaled, miss, overflow, sample };
});
console.log(JSON.stringify(info));
await page.screenshot({ path: 'shots/82-runs-page.png', timeout: 60000 });
await app.close();

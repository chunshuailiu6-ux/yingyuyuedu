import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-exam-anchor');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(profile, 'data'), { recursive: true });

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1400);
await page.locator('.card').first().click();
await page.waitForTimeout(4000);
await page.evaluate(() => document.querySelectorAll('.pdf-page')[1].scrollIntoView({ block: 'start' }));
await page.waitForTimeout(1500);

const readTop = () => page.evaluate(() => {
  const scroll = document.querySelector('.pdf-scroll');
  const host = scroll.getBoundingClientRect();
  const first = [...document.querySelectorAll('.pdf-line')]
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => r.bottom > host.top + 4)
    .sort((a, b) => a.r.top - b.r.top)[0];
  return {
    top: first?.el.textContent?.slice(0, 36) || null,
    offset: first ? Math.round(first.r.top - host.top) : null,
    pageWidth: Math.round(document.querySelector('.pdf-page').getBoundingClientRect().width),
    scrollTop: Math.round(scroll.scrollTop),
  };
});

const before = await readTop();
await page.evaluate(() => {
  const scroll = document.querySelector('.pdf-scroll');
  const host = scroll.getBoundingClientRect();
  const line = [...document.querySelectorAll('.pdf-line')].find((el) => {
    const r = el.getBoundingClientRect();
    return r.top > host.top + 80;
  });
  const range = document.createRange();
  range.selectNodeContents(line);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  scroll.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
});
await page.waitForSelector('.toolbar .swatch', { timeout: 8000 });
await page.locator('.tb-btn', { hasText: '译' }).click();
await page.waitForTimeout(2400);
const after = await readTop();
console.log('翻译前:', JSON.stringify(before));
console.log('翻译后:', JSON.stringify(after));
console.log('原文:', JSON.stringify(await page.evaluate(() => document.querySelector('.trans-query')?.textContent?.slice(0, 60) || null)));
await app.close();

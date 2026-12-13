import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-exam-fix');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(profile, 'data'), { recursive: true });

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1400);
await page.locator('.card').first().click();
await page.waitForTimeout(4000);

// 滚到完形填空那页（第 2 页）
await page.evaluate(() => document.querySelectorAll('.pdf-page')[1].scrollIntoView({ block: 'start' }));
await page.waitForTimeout(1400);

const pick = () => page.evaluate(() => {
  const scroll = document.querySelector('.pdf-scroll');
  const host = scroll.getBoundingClientRect();
  const first = [...document.querySelectorAll('.pdf-line')]
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => r.bottom > host.top + 60 && r.top < host.top + 260)
    .sort((a, b) => a.r.top - b.r.top)[0];
  return { text: first?.el.textContent?.slice(0, 30) || null, top: first ? Math.round(first.r.top - host.top) : null };
});

const before = await pick();
await page.evaluate(() => {
  const scroll = document.querySelector('.pdf-scroll');
  const host = scroll.getBoundingClientRect();
  const line = [...document.querySelectorAll('.pdf-line')].find((el) => {
    const r = el.getBoundingClientRect();
    return r.top > host.top + 100 && r.top < host.top + 220;
  });
  const range = document.createRange();
  range.selectNodeContents(line);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  scroll.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
});
await page.waitForSelector('.toolbar .swatch', { timeout: 8000 });
const selected = await page.evaluate(() => window.getSelection()?.toString().trim().slice(0, 50));
const targetBox = await page.evaluate(() => {
  const line = window.getSelection()?.anchorNode?.parentElement;
  const r = line?.getBoundingClientRect();
  return r ? { top: Math.round(r.top), left: Math.round(r.left) } : null;
});
await page.locator('.tb-btn', { hasText: '译' }).click();
await page.waitForTimeout(2200);
const after = await page.evaluate((box) => {
  const scroll = document.querySelector('.pdf-scroll');
  const host = scroll.getBoundingClientRect();
  const line = window.getSelection()?.anchorNode?.parentElement;
  const r = line?.getBoundingClientRect();
  return {
    sameLineVisible: r ? r.top > host.top && r.bottom < host.bottom : null,
    shift: r && box ? Math.round(r.top - box.top) : null,
    query: document.querySelector('.trans-query')?.textContent?.slice(0, 50) || null,
  };
}, targetBox);
console.log('翻译前:', JSON.stringify(before));
console.log('选中:', JSON.stringify(selected));
console.log('翻译后:', JSON.stringify(after));
await page.screenshot({ path: 'shots/75-exam-translate.png', timeout: 30000 });
await app.close();

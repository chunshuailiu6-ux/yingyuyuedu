import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;

// 独立 profile，绝不动真实数据
const PROFILE = prepareProfile('probe-auto');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
const logs = [];
page.on('console', (m) => {
  if (m.type() === 'error') logs.push(m.text());
});
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.locator('.card').filter({ hasText: 'Quiet' }).first().click();
await page.waitForSelector('.article-body .sent', { timeout: 15000 });

const started = Date.now();
let state = null;
for (let i = 0; i < 40; i += 1) {
  state = await page.evaluate(() => ({
    sentences: document.querySelectorAll('.sent').length,
    filled: Array.from(document.querySelectorAll('.sent-zh')).filter(
      (el) => el.textContent.trim() && !el.classList.contains('is-pending')
    ).length,
    pending: document.querySelectorAll('.sent-zh.is-pending').length,
    missing: document.querySelectorAll('.sent-zh.is-missing').length,
  }));
  if (!state.pending) break;
  // walk down the article so the lazy observer keeps feeding the queue
  await page.evaluate(() => {
    const el = document.querySelector('.reader-scroll');
    el.scrollTop = el.scrollTop + 700;
  });
  await page.waitForTimeout(1000);
}
console.log('elapsed ms:', Date.now() - started);
console.log('state:', JSON.stringify(state));
const sample = await page.evaluate(() =>
  Array.from(document.querySelectorAll('.article-body .para'))
    .slice(0, 2)
    .map((p) => ({
      en: p.querySelector('.sent')?.textContent?.slice(0, 50),
      zh: p.querySelector('.sent-zh')?.textContent?.slice(0, 40),
    }))
);
console.log('sample:', JSON.stringify(sample, null, 1));
console.log('--- console ---', logs.length ? logs.slice(0, 3).join(' | ') : '(none)');
await page.screenshot({ path: 'shots/39-bing-translated.png', timeout: 40000 });
await app.close();

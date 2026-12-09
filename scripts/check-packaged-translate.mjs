import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('packaged-translate');
const exe = path.resolve(process.env.MARGIN_EXE || 'release/win-unpacked/Margin.exe');
const app = await electron.launch({
  executablePath: exe,
  args: [`--user-data-dir=${PROFILE}`],
  timeout: 60000,
});
try {
  const page = await app.firstWindow();
  await page.waitForSelector('.rail', { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.locator('.card').filter({ hasText: 'Quiet' }).first().click();
  await page.waitForSelector('.article-body .sent', { timeout: 20000 });
  let state = null;
  for (let i = 0; i < 30; i += 1) {
    state = await page.evaluate(() => ({
      sentences: document.querySelectorAll('.sent').length,
      filled: Array.from(document.querySelectorAll('.sent-zh')).filter((el) => el.textContent.trim() && !el.classList.contains('is-pending')).length,
      pending: document.querySelectorAll('.sent-zh.is-pending').length,
      missing: document.querySelectorAll('.sent-zh.is-missing').length,
    }));
    if (!state.pending) break;
    await page.evaluate(() => { const el = document.querySelector('.reader-scroll'); el.scrollTop += 700; });
    await page.waitForTimeout(900);
  }
  console.log('packaged translation:', JSON.stringify(state));
  const sample = await page.evaluate(() => document.querySelector('.sent-zh')?.textContent || '');
  console.log('first zh:', sample.slice(0, 40));
} finally {
  await app.close().catch(() => {});
}

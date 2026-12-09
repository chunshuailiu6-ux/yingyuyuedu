// 老设置（19 / 1.9 / 58）升级后应该自动迁到紧凑排版（17 / 1.68 / 52）。
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('typo-migrate');
const dataDir = path.join(PROFILE, 'data');
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(
  path.join(dataDir, 'settings.json'),
  JSON.stringify({ theme: 'plain', fontSize: 19, lineHeight: 1.9, measure: 58, bilingual: true, ttsRate: 0.92 }, null, 2)
);
console.log('before:', fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8').replace(/\s+/g, ' '));

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(2500);
const applied = await page.evaluate(() => {
  const css = getComputedStyle(document.documentElement);
  return {
    bodyFont: getComputedStyle(document.querySelector('.article-body') || document.body).fontSize,
    lsFlag: localStorage.getItem('margin:typography-compact'),
    stored: localStorage.getItem('margin:settings')?.slice(0, 80),
  };
});
console.log('applied:', JSON.stringify(applied));
await app.close();

const after = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'));
console.log('after:', JSON.stringify({ fontSize: after.fontSize, lineHeight: after.lineHeight, measure: after.measure }));

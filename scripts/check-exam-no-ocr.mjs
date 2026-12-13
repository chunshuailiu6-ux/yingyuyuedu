// 有文字层的试卷：不该触发 OCR
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-exam-ocrcheck');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(profile, 'data'), { recursive: true });

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1500);
await page.locator('.card').first().click();
await page.waitForTimeout(6000);
const info = await page.evaluate(() => ({
  lines: document.querySelectorAll('.pdf-line').length,
  ocrWords: document.querySelectorAll('.pdf-ocr-word').length,
  ocrBadges: [...document.querySelectorAll('.pdf-ocr-badge')].map((b) => b.textContent),
  canvases: document.querySelectorAll('.pdf-page canvas').length,
  firstText: document.querySelector('.pdf-line')?.textContent?.slice(0, 30) || null,
}));
console.log('试卷页:', JSON.stringify(info));
await app.close();

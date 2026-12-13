// 装机版最后一遍：两篇真实试卷都按真文字显示、旧高亮还在、扫描件才 OCR
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-final-real');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(profile, 'data'), { recursive: true });

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 90000 });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message.slice(0, 120)));
await page.waitForSelector('.card', { timeout: 30000 });
await page.waitForTimeout(1500);
for (const title of ['2024', 'Section']) {
  await page.locator('.card', { hasText: title }).first().click();
  await page.waitForTimeout(6000);
  const info = await page.evaluate(() => ({
    lines: document.querySelectorAll('.pdf-run').length,
    ocr: document.querySelectorAll('.pdf-ocr-word').length,
    highlights: document.querySelectorAll('.pdf-hl').length,
    canvases: document.querySelectorAll('.pdf-page canvas').length,
    head: (document.querySelector('.pdf-lines')?.textContent || '').slice(0, 30),
  }));
  console.log(title, JSON.stringify(info));
  await page.locator('.icon-btn[title="返回书架"]').click();
  await page.waitForTimeout(800);
}
console.log('pageerror:', errors.length ? errors : 'none');
await app.close();

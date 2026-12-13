// 装好的版本上一起验：2024 试卷（原缺 CMap）按真文字显示 + 纯扫描件走 OCR
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-final-verify');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(profile, 'data'), { recursive: true });

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 90000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
await page.waitForSelector('.card', { timeout: 30000 });
await page.waitForTimeout(1500);
await page.locator('.card', { hasText: '2024' }).first().click();
await page.waitForTimeout(8000);
const exam = await page.evaluate(() => {
  const el = document.querySelector('.pdf-page');
  const line = el.querySelector('.pdf-line');
  const range = document.createRange();
  const lineText = line.textContent;
  range.setStart(line.firstChild, 0);
  range.setEnd(line.firstChild, Math.min(6, lineText.length));
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  const box = range.getBoundingClientRect();
  const rects = [...el.querySelectorAll('.pdf-hl, .pdf-lines')];
  return {
    lines: el.querySelectorAll('.pdf-line').length,
    ocr: el.querySelectorAll('.pdf-ocr-word').length,
    text: (el.querySelector('.pdf-lines')?.textContent || '').slice(0, 40),
    selected: sel.toString(),
    box: { x: Math.round(box.left), y: Math.round(box.top), w: Math.round(box.width), h: Math.round(box.height) },
    rectHosts: rects.length,
  };
});
console.log('2024 试卷:', JSON.stringify(exam));
const words = await page.evaluate(async () => (await window.margin.articles.list()).filter((a) => a.kind === 'pdf').map((a) => ({ t: a.title.slice(0, 10), w: a.wordCount })));
console.log('文章字数:', JSON.stringify(words));
await app.close();

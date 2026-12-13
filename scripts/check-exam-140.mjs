import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-exam-140');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(profile, 'data'), { recursive: true });

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200)); });
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1500);
await page.locator('.card').first().click();
await page.waitForTimeout(4000);

const info = await page.evaluate(() => {
  const pages = [...document.querySelectorAll('.pdf-page')];
  const linesPage0 = [...(pages[0]?.querySelectorAll('.pdf-line') || [])];
  const texts = linesPage0.map((el) => el.textContent);
  const blanks = texts.join(' ').match(/\b(1|2|3|4|5)[.、)]/g) || [];
  const hls = [...document.querySelectorAll('.pdf-hl-layer .pdf-hl')];
  const firstHl = hls[0]?.getBoundingClientRect();
  const pageRect = pages[0]?.getBoundingClientRect();
  // 找离这条高亮最近的行
  let best = null;
  for (const el of linesPage0) {
    const r = el.getBoundingClientRect();
    if (!firstHl || !pageRect) break;
    const dy = Math.abs(r.top - firstHl.top);
    if (!best || dy < best.dy) best = { dy: Math.round(dy), dx: Math.round(r.left - firstHl.left), text: el.textContent.slice(0, 30) };
  }
  return {
    pages: pages.length,
    canvii: document.querySelectorAll('.pdf-page canvas').length,
    linesPage0: linesPage0.length,
    head: texts.slice(0, 6),
    blankMarks: blanks.slice(0, 12),
    highlights: hls.length,
    nearest: best,
  };
});
console.log(JSON.stringify(info, null, 0));
await page.screenshot({ path: 'shots/72-exam-text.png', timeout: 30000 });
await app.close();

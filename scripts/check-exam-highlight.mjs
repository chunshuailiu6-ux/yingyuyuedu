import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-exam-hl');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(profile, 'data'), { recursive: true });

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
await page.locator('.card').first().click();
await page.waitForTimeout(3500);

// 滚到有高亮的页，等文字渲染出来
const report = await page.evaluate(async () => {
  const out = [];
  const pages = [...document.querySelectorAll('.pdf-page')];
  const targets = pages.map((el, i) => ({ el, i })).filter(({ el }) => el.querySelector('.pdf-hl'));
  for (const { el, i } of targets) {
    el.scrollIntoView({ block: 'center' });
    await new Promise((r) => setTimeout(r, 1200));
    const hls = [...el.querySelectorAll('.pdf-hl')];
    const lines = [...el.querySelectorAll('.pdf-line')];
    for (const hl of hls) {
      const h = hl.getBoundingClientRect();
      let best = null;
      for (const line of lines) {
        const r = line.getBoundingClientRect();
        const overlap = Math.min(h.bottom, r.bottom) - Math.max(h.top, r.top);
        if (overlap <= 0) continue;
        const dx = Math.round(r.left - h.left);
        const dy = Math.round(h.top - r.top);
        if (!best || Math.abs(dy) < Math.abs(best.dy)) best = { dx, dy, text: line.textContent.slice(0, 26) };
      }
      out.push({ page: i + 1, ...best });
    }
  }
  return out;
});
console.log('高亮对位:', JSON.stringify(report, null, 0));
await page.screenshot({ path: 'shots/73-exam-highlight.png', timeout: 30000 });
await app.close();

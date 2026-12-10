// 用真实资料的副本验证：句子高亮里已经有单词高亮的那篇文章，两层都在。
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;

const real = path.join(process.env.APPDATA, 'Margin', 'data');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'margin-real-'));
const data = path.join(root, 'data');
fs.mkdirSync(data, { recursive: true });
fs.cpSync(real, data, { recursive: true });

const app = await electron.launch({
  args: ['.', `--user-data-dir=${root}`],
  cwd: process.cwd(),
  timeout: 60000,
});
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(1200);

await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1600, 1000);
  win.center();
});
await page.waitForTimeout(500);

const titles = await page.evaluate(() => [...document.querySelectorAll('.card .card-title, .card h3')].map((el) => el.textContent.trim()));
console.log('书架:', JSON.stringify(titles));

await page.locator('.card').first().click();
await page.waitForSelector('.reader-scroll', { timeout: 20000 });
await page.waitForTimeout(3000);

const report = await page.evaluate(() => {
  const out = [];
  for (const p of document.querySelectorAll('p.sent')) {
    const marks = [...p.querySelectorAll('mark')];
    if (marks.length < 2) continue;
    out.push({
      pi: p.dataset.pi,
      marks: marks.map((m) => ({
        color: [...m.classList].find((c) => c.startsWith('hl-') && !c.startsWith('hl-note')),
        inner: m.className.includes('is-inner'),
        text: m.textContent.slice(0, 18),
      })),
    });
    if (out.length >= 3) break;
  }
  return out;
});
console.log('真实文章里的叠加:', JSON.stringify(report, null, 0));
await page.screenshot({ path: 'shots/64-real-nested.png', timeout: 30000 });
await app.close();
fs.rmSync(root, { recursive: true, force: true });

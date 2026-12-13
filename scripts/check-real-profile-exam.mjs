// 用真实书库（%APPDATA%\Margin）看 2024 卷子：只剩文字、排版照旧、没有扫描图
import { _electron as electron } from 'playwright-core';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const app = await electron.launch({ executablePath: exe, timeout: 90000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.card', { timeout: 30000 });
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1500, 1000);
  win.center();
});
const cards = page.locator('.card');
console.log('书架:', await cards.count(), '| 卡片:', await page.evaluate(() => [...document.querySelectorAll('.card-title')].map((t) => t.textContent?.trim())));
await page.locator('.card', { hasText: '2024年考研' }).first().click();
await page.waitForSelector('.pdf-run', { timeout: 120000 });
await page.waitForTimeout(2000);
const report = await page.evaluate(() => {
  const pages = [...document.querySelectorAll('.pdf-page')];
  const runs = [...document.querySelectorAll('.pdf-run')];
  const first = pages[0];
  const sample = runs.slice(0, 4).map((el) => {
    const rect = el.getBoundingClientRect();
    const pageRect = first.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      text: (el.textContent || '').slice(0, 20),
      fontSize: style.fontSize,
      left: Math.round(rect.left - pageRect.left),
      top: Math.round(rect.top - pageRect.top),
    };
  });
  return {
    pages: pages.length,
    runs: runs.length,
    canvases: document.querySelectorAll('.pdf-scroll canvas').length,
    sub: document.querySelector('.reader-sub')?.textContent?.trim(),
    sample,
  };
});
console.log('2024 卷子:', JSON.stringify(report));
await page.screenshot({ path: 'shots/97-exam-real-text-only.png', timeout: 60000 });
await app.close();

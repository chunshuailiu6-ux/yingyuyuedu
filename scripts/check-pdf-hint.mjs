// 旧的 PDF 重排文章会看到「重新导入按原样显示」提示
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const profile = path.join(process.env.TEMP, 'margin-pdf-hint');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(profile, 'data'), { recursive: true });

const app = await electron.launch({ args: ['.', `--user-data-dir=${profile}`], cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);

const titles = await page.evaluate(() => [...document.querySelectorAll('.card .card-title')].map((n) => n.textContent));
for (let i = 0; i < titles.length; i += 1) {
  await page.locator('.card').nth(i).click();
  await page.waitForTimeout(1400);
  const info = await page.evaluate(() => ({
    title: document.querySelector('.reader-title')?.textContent?.slice(0, 26),
    hint: document.querySelector('.pdf-hint')?.textContent?.replace(/\s+/g, ' ').trim() || null,
    linkText: document.querySelector('.pdf-hint .link-btn')?.textContent || null,
  }));
  console.log(i, JSON.stringify(info));
  if (info.hint) await page.screenshot({ path: 'shots/69-pdf-hint.png', timeout: 30000 });
  await page.locator('.icon-btn[title="返回书架"]').click();
  await page.waitForTimeout(600);
}
await app.close();

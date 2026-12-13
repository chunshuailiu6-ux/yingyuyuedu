// 真实数据在安装版 1.4.0 里是否照常：书架、旧的重排文章、PDF 文章
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-real-140');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(profile, 'data'), { recursive: true });

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200));
});
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1500);

const shelf = await page.evaluate(() => ({
  cards: document.querySelectorAll('.card').length,
  titles: [...document.querySelectorAll('.card .card-title')].map((n) => n.textContent.slice(0, 24)),
}));
console.log('书架:', JSON.stringify(shelf));

for (let i = 0; i < shelf.cards; i += 1) {
  await page.locator('.card').nth(i).click();
  await page.waitForTimeout(2200);
  const info = await page.evaluate(() => ({
    title: document.querySelector('.reader-title')?.textContent?.slice(0, 22),
    kind: document.querySelector('.pdf-reader') ? 'pdf' : 'text',
    paragraphs: document.querySelectorAll('.article .para, .article .sent-row, .article p').length,
    pdfPages: document.querySelectorAll('.pdf-page').length,
    highlights: document.querySelectorAll('.hl').length,
    error: document.querySelector('.pdf-error')?.textContent?.slice(0, 80) || null,
  }));
  console.log('打开', i, JSON.stringify(info));
  await page.locator('.icon-btn[title="返回书架"]').click();
  await page.waitForTimeout(700);
}

await page.screenshot({ path: 'shots/68-real-140.png', timeout: 30000 });
await app.close();

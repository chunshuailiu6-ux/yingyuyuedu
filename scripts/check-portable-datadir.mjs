// 验证免安装版（单文件 exe）用的是哪个数据目录——只读探测，不改数据。
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;

const exe = path.resolve('release/Margin 1.2.4.exe');
const before = {
  articles: fs.readdirSync(path.join(process.env.APPDATA, 'Margin', 'data', 'articles')).length,
  favorites: fs.existsSync(path.join(process.env.APPDATA, 'Margin', 'data', 'favorites.json')),
};

let app;
try {
  app = await electron.launch({ executablePath: exe, args: [], timeout: 90000 });
  const page = await app.firstWindow();
  await page.waitForSelector('.rail', { timeout: 40000 });
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => window.margin.info());
  const titles = await page.$$eval('.card .card-title', (els) => els.map((el) => el.textContent.trim()));
  console.log('免安装版 info:', JSON.stringify(info));
  console.log('免安装版看到的书架:', JSON.stringify(titles));
} catch (err) {
  console.log('playwright 附着失败:', err.message.split('\n')[0]);
} finally {
  if (app) await app.close();
}

const after = {
  articles: fs.readdirSync(path.join(process.env.APPDATA, 'Margin', 'data', 'articles')).length,
  favorites: fs.existsSync(path.join(process.env.APPDATA, 'Margin', 'data', 'favorites.json')),
};
console.log('数据前后对比:', JSON.stringify(before), '->', JSON.stringify(after));

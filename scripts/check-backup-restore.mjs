// 在独立 profile 里演练：导入 → 备份 → 全删 → 一键恢复。
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('backup');
const backupRoot = path.join(path.dirname(PROFILE), `margin-backup-${process.pid}`);

const launch = async () => {
  const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
  const page = await app.firstWindow();
  await page.waitForSelector('.rail', { timeout: 20000 });
  await page.waitForTimeout(1200);
  return { app, page };
};

const titles = (page) => page.$$eval('.card .card-title', (els) => els.map((el) => el.textContent.trim()));

// 1. 导入一篇文章
let { app, page } = await launch();
await page.evaluate(async () => {
  const files = await window.margin.readDropped([String.raw`D:\yingyuyuedu\test-pdfs\bilingual.pdf`]);
  for (const file of files) {
    await window.margin.articles.create({
      title: file.title,
      paragraphs: file.paragraphs,
      translations: file.translations,
      source: file.name,
      pages: file.pages,
    });
  }
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
console.log('after import:', await titles(page));
const info1 = await page.evaluate(() => window.margin.info());
console.log('backup dir:', info1.backupDir, '| count:', info1.backupCount);
await app.close();

// 2. 再开一次：启动时应留下快照；然后把文章全删掉
({ app, page } = await launch());
const info2 = await page.evaluate(() => window.margin.info());
console.log('after relaunch, snapshots:', info2.backupCount, '| latest:', info2.backupLatest);
const ids = await page.evaluate(async () => (await window.margin.articles.list()).map((a) => a.id));
for (const id of ids) await page.evaluate((articleId) => window.margin.articles.remove(articleId), id);
await page.reload();
await page.waitForTimeout(800);
console.log('after deleting all:', await titles(page));
await app.close();

// 3. 数据没了，但快照还在 → 一键恢复
fs.mkdirSync(path.dirname(backupRoot), { recursive: true });
({ app, page } = await launch());
const info3 = await page.evaluate(() => window.margin.info());
console.log('empty library, snapshots still:', info3.backupCount);
const restored = await page.evaluate(() => window.margin.restoreBackup());
console.log('restore result:', JSON.stringify(restored));
await page.reload();
await page.waitForTimeout(1200);
console.log('after restore:', await titles(page));
await app.close();
console.log('profile:', PROFILE);

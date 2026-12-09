// 把用户原本导入过的 PDF 重新导回真实书库（%APPDATA%\Margin\data）。
// 这个脚本刻意不隔离 profile：它就是在修数据。
// 用法：
//   node scripts/restore-articles.mjs               # 默认这几个文件
//   node scripts/restore-articles.mjs "D:\某目录"   # 目录里的所有 PDF 一起导入
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;

const DEFAULT_FILES = [
  'D:\\英语文章\\经济学人\\经济学人-科技\\如何低成本为建筑物降温（上）.pdf',
  'D:\\英语文章\\经济学人\\经济学人-科技\\猪器官移植何以“跨物种救命”（上）.pdf',
  'D:\\英语文章\\经济学人\\经济学人-科技\\猪器官移植何以“跨物种救命”（下）.pdf',
];

const arg = process.argv[2];
let files = DEFAULT_FILES;
if (arg) {
  const abs = path.resolve(arg);
  if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) {
    files = fs
      .readdirSync(abs)
      .filter((f) => f.toLowerCase().endsWith('.pdf'))
      .map((f) => path.join(abs, f));
  } else if (fs.existsSync(abs)) {
    files = [abs];
  }
}
files = files.filter((f) => fs.existsSync(f));
console.log('to import:', files.length, 'file(s)');
if (!files.length) process.exit(1);

const app = await electron.launch({ args: ['.'], cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(1000);

const result = await page.evaluate(async (paths) => {
  const files = await window.margin.readDropped(paths);
  const done = [];
  for (const file of files) {
    if (file.error) {
      done.push({ name: file.name, error: file.error });
      continue;
    }
    const article = await window.margin.articles.create({
      title: file.title,
      paragraphs: file.paragraphs,
      translations: file.translations,
      source: file.name,
      pages: file.pages,
    });
    done.push({ name: file.name, title: article.title, paragraphs: article.paragraphs.length, pages: file.pages });
  }
  return done;
}, files);
result.forEach((r) => console.log(' -', JSON.stringify(r)));

await page.reload();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(1500);
const library = await page.$$eval('.card', (els) =>
  els.map((el) => ({
    title: el.querySelector('.card-title')?.textContent?.trim(),
    meta: el.querySelector('.card-meta')?.textContent?.replace(/\s+/g, ' ').trim(),
  }))
);
console.log('library now:', JSON.stringify(library, null, 1));
await page.screenshot({ path: 'shots/42-restored-library.png', timeout: 30000 });
console.log('errors:', errors.length ? errors.slice(0, 2) : 'none');
await app.close();

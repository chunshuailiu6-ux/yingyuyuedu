// 验证“安装后的版本”确实带上了两栏翻页（页码、整屏翻页、进度条）。
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-installed-profile');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
console.log('exe:', exe);

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
await page.waitForTimeout(1200);

// 用真实的 PDF 走一遍导入
const pdfs = ['D:\\英语文章\\经济学人\\经济学人-科技\\猪器官移植何以“跨物种救命”（上）.pdf'];
const available = pdfs.filter((p) => fs.existsSync(p));
console.log('可用 PDF:', available.length);
if (available.length) {
  const imported = await page.evaluate(async (files) => {
    const list = await window.margin.readDropped(files);
    for (const file of list) {
      if (file.error) return [{ error: file.error }];
      await window.margin.articles.create({
        title: file.title,
        paragraphs: file.paragraphs,
        translations: file.translations,
        source: file.name,
        pages: file.pages,
      });
    }
    return list.map((f) => ({ title: f.title, paragraphs: f.paragraphs?.length }));
  }, available);
  console.log('导入:', JSON.stringify(imported));
}

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1920, 1080));
await page.waitForTimeout(800);
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2800);

const read = () =>
  page.evaluate(() => ({
    label: [...document.querySelectorAll('.reader-sub span')].map((s) => s.textContent).join(' '),
    transform: getComputedStyle(document.querySelector('.article')).transform,
    progress: document.querySelector('.reader-progress')?.style.width,
    paged: document.querySelector('.reader-scroll')?.classList.contains('is-paged'),
  }));

console.log('打开:', JSON.stringify(await read()));
await page.mouse.move(900, 600);
await page.mouse.wheel(0, 120);
await page.waitForTimeout(600);
console.log('翻一屏:', JSON.stringify(await read()));
await page.mouse.wheel(0, 120);
await page.waitForTimeout(600);
console.log('再翻一屏:', JSON.stringify(await read()));
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' })));
await page.waitForTimeout(700);
console.log('最后一页:', JSON.stringify(await read()));
await page.screenshot({ path: 'shots/53-installed-125.png', timeout: 30000 });
await app.close();

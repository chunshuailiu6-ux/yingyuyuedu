import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;

// 打包版检查也用独立 profile，别把测试文章写进真实书库
const PROFILE = prepareProfile('packaged-pdf');

const exe = path.resolve(process.env.MARGIN_EXE || 'release/win-unpacked/Margin.exe');
const pdf = path.resolve(process.env.MARGIN_PDF || 'test-pdfs/bilingual.pdf');

const app = await electron.launch({
  executablePath: exe,
  args: [`--user-data-dir=${PROFILE}`],
  timeout: 60000,
});
try {
  const page = await app.firstWindow();
  await page.waitForSelector('.rail', { timeout: 30000 });
  await page.waitForTimeout(1200);

  await app.evaluate(async ({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
  }, pdf);

  await page.locator('.rail .btn-primary').click();
  await page.waitForSelector('.modal', { timeout: 8000 });
  await page.locator('.tab-row button:has-text("从文件导入")').click();
  await page.locator('.modal button:has-text("选择文件")').click();

  await page.waitForSelector('.article-body .sent', { timeout: 40000 });
  await page.waitForTimeout(1200);
  const state = await page.evaluate(() => ({
    title: document.querySelector('.reader-title')?.textContent || '',
    sub: document.querySelector('.reader-sub')?.textContent || '',
    sentences: document.querySelectorAll('.sent').length,
    translations: Array.from(document.querySelectorAll('.sent-zh')).filter((el) => el.textContent.trim())
      .length,
    protocol: location.protocol,
    theme: document.documentElement.dataset.theme,
  }));
  console.log('packaged import:', JSON.stringify(state));

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1920, 1080));
  await page.waitForTimeout(2000);
  const wide = await page.evaluate(() => ({
    paged: document.querySelector('.reader-scroll').classList.contains('is-paged'),
    cols: (() => {
      const xs = new Set();
      document.querySelectorAll('.sent').forEach((s) => xs.add(Math.round(s.getBoundingClientRect().x)));
      return xs.size;
    })(),
  }));
  console.log('packaged wide:', JSON.stringify(wide));
} finally {
  await app.close().catch(() => {});
}

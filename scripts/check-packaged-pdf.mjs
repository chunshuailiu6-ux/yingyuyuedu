import { _electron as electron } from 'playwright-core';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;

const exe = path.resolve(process.env.MARGIN_EXE || 'release/win-unpacked/Margin.exe');
const pdf = path.resolve('test-pdfs/print-article.pdf');

const app = await electron.launch({ executablePath: exe, args: [], timeout: 60000 });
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

  await page.waitForSelector('.article-body > p', { timeout: 40000 });
  await page.waitForTimeout(800);
  const state = await page.evaluate(() => ({
    title: document.querySelector('.reader-title')?.textContent || '',
    sub: document.querySelector('.reader-sub')?.textContent || '',
    paragraphs: document.querySelectorAll('.article-body > p').length,
    protocol: location.protocol,
  }));
  console.log('packaged pdf import:', JSON.stringify(state));
} finally {
  await app.close().catch(() => {});
}

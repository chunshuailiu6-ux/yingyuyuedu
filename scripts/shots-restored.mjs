import { _electron as electron } from 'playwright-core';

delete process.env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: 'shots/43-library-restored.png', timeout: 30000 });

await page.locator('.card', { hasText: '猪器官移植何以“跨物种救命”（上）' }).first().click();
await page.waitForSelector('.article-body .sent', { timeout: 30000 });
await page.waitForTimeout(12000);
const state = await page.evaluate(() => ({
  title: document.querySelector('.article-title')?.textContent,
  sentences: document.querySelectorAll('.article-body p.sent').length,
  translations: [...document.querySelectorAll('.article-body p.sent-zh')].filter((el) => el.textContent.trim()).length,
}));
console.log('reader:', JSON.stringify(state));
await page.screenshot({ path: 'shots/44-reader-restored.png', timeout: 30000 });
await app.close();

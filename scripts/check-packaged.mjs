import { _electron as electron } from 'playwright-core';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = 'release/win-unpacked/Margin.exe';
const app = await electron.launch({ executablePath: exe, args: [], timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('console', m.text()));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(1500);

const state = await page.evaluate(() => ({
  title: document.querySelector('.card-title')?.textContent,
  cards: document.querySelectorAll('.card').length,
  aside: !!document.querySelector('.lib-aside'),
  fonts: document.fonts.check('16px Newsreader'),
  size: { w: innerWidth, h: innerHeight },
  protocol: location.protocol,
}));
console.log('packaged state:', JSON.stringify(state));
await page.screenshot({ path: 'shots/17-packaged.png', animations: 'disabled' });
await page.locator('.card').first().click();
await page.waitForSelector('.article-body p', { timeout: 10000 });
await page.waitForTimeout(1200);
await page.screenshot({ path: 'shots/18-packaged-reader.png', animations: 'disabled' });
console.log('reader paragraphs:', await page.locator('.article-body p').count());
await app.close();

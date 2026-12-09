import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;

// 独立 profile，绝不动真实数据
const PROFILE = prepareProfile('probe-cols');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForSelector('.card', { timeout: 20000 });
// pick the longest article so the two column paging actually has columns to turn
await page.evaluate(async () => {
  const list = await window.margin.articles.list();
  const sorted = [...list].sort((a, b) => (b.words || 0) - (a.words || 0));
  return sorted[0]?.title;
});
await page.locator('.card').filter({ hasText: 'Quiet' }).first().click();
await page.waitForSelector('.article-body .sent', { timeout: 15000 });
await page.waitForTimeout(2500);

const probe = async (width, label) => {
  await app.evaluate(({ BrowserWindow }, w) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setSize(w, 1000);
  }, width);
  await page.waitForTimeout(2600);
  const m = await page.evaluate(() => {
    const scroll = document.querySelector('.reader-scroll');
    const article = document.querySelector('.article');
    const styles = getComputedStyle(article);
    const first = document.querySelector('.sent');
    const rect = first?.getBoundingClientRect();
    return {
      window: window.innerWidth,
      paged: scroll.classList.contains('is-paged'),
      clientW: scroll.clientWidth,
      scrollW: scroll.scrollWidth,
      scrollH: scroll.scrollHeight,
      colWidth: Math.round(parseFloat(styles.columnWidth) || 0),
      colGap: Math.round(parseFloat(styles.columnGap) || 0),
      articleH: Math.round(article.getBoundingClientRect().height),
      articleW: Math.round(article.getBoundingClientRect().width),
      firstSent: rect ? { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width) } : null,
      zh: document.querySelectorAll('.sent-zh').length,
      pending: document.querySelectorAll('.sent-zh.is-pending').length,
      progress: document.querySelector('.reader-progress')?.style.width,
    };
  });
  console.log(label, width, JSON.stringify(m));
};

for (const w of [1340, 1440, 1560, 1700, 1920]) await probe(w, 'layout');

// paging behaviour in two column mode
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1920, 1060));
await page.waitForTimeout(1500);
await page.mouse.move(900, 600);
const steps = [];
for (let i = 0; i < 3; i += 1) {
  await page.mouse.wheel(0, 420);
  await page.waitForTimeout(700);
  steps.push(
    await page.evaluate(() => ({
      left: Math.round(document.querySelector('.reader-scroll').scrollLeft),
      max:
        document.querySelector('.reader-scroll').scrollWidth -
        document.querySelector('.reader-scroll').clientWidth,
      progress: document.querySelector('.reader-progress')?.style.width,
    }))
  );
}
console.log('wheel paging:', JSON.stringify(steps));

// wheel back up
await page.mouse.wheel(0, -420);
await page.waitForTimeout(700);
console.log(
  'wheel back:',
  await page.evaluate(() => Math.round(document.querySelector('.reader-scroll').scrollLeft))
);

await page.screenshot({ path: path.join('shots', '28-two-col-paged.png'), timeout: 40000 });
console.log('shot 28-two-col-paged');
await app.close();

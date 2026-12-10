// 默认「上下滚动」单栏：滚轮应该让正文上下滚动，而不是左右翻栏。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scroll');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (txt) => {
  const files = await window.margin.readDropped([txt]);
  for (const file of files) {
    const paragraphs = file.paragraphs || String(file.text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    await window.margin.articles.create({ title: paragraphs[0].slice(0, 40), paragraphs, source: 'probe' });
  }
}, path.resolve('test-pdfs/long-article.txt'));

await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1920, 1080);
  win.center();
});
await page.waitForTimeout(500);
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForSelector('.reader-scroll', { timeout: 20000 });
await page.waitForTimeout(2800);

const state = () =>
  page.evaluate(() => {
    const scroller = document.querySelector('.reader-scroll');
    const art = document.querySelector('.article');
    const cs = getComputedStyle(art);
    const view = scroller.getBoundingClientRect();
    const ab = art.getBoundingClientRect();
    const sent = document.querySelector('.article-body .sent');
    const zh = document.querySelector('.article-body .sent-zh');
    const s = sent ? getComputedStyle(sent) : null;
    const z = zh ? getComputedStyle(zh) : null;
    return {
      paged: scroller.classList.contains('is-paged'),
      layout: (s ? getComputedStyle(art).columnCount : 'n/a'),
      scrollTop: Math.round(scroller.scrollTop),
      scrollHeight: Math.round(scroller.scrollHeight),
      clientHeight: Math.round(scroller.clientHeight),
      transform: cs.transform,
      articleWidth: Math.round(ab.width),
      sideGap: Math.round(ab.left - view.left),
      en: s ? { size: s.fontSize, lh: s.lineHeight, align: s.textAlign } : null,
      zh: z ? { size: z.fontSize, color: z.color } : null,
      headVisible: Boolean(document.querySelector('.article-head')?.getBoundingClientRect().height),
      meta: document.querySelector('.article-meta')?.innerText.replace(/\s+/g, ' ').slice(0, 40),
    };
  });

console.log('打开:', JSON.stringify(await state()));

await page.mouse.move(960, 600);
await page.mouse.wheel(0, 400);
await page.waitForTimeout(500);
console.log('滚一下:', JSON.stringify(await state()));

await page.mouse.wheel(0, 1600);
await page.waitForTimeout(600);
console.log('再滚:', JSON.stringify(await state()));

// 切到两栏翻页
await page.evaluate(async () => {
  await window.margin.settings.set({ layout: 'paged' });
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2600);
console.log('两栏模式:', JSON.stringify(await state()));

// 切回上下滚动
await page.evaluate(async () => {
  await window.margin.settings.set({ layout: 'scroll' });
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2600);
console.log('切回滚动:', JSON.stringify(await state()));
await page.screenshot({ path: 'shots/61-scroll-mode.png', timeout: 30000 });
await app.close();

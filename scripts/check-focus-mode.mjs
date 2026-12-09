// 最大化阅读时左侧导航应该收起，还原后回来；正文宽度随之变化。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('focus');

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

const state = () =>
  page.evaluate(() => {
    const scroller = document.querySelector('.reader-scroll');
    const article = document.querySelector('.article');
    return {
      innerWidth: window.innerWidth,
      rail: Boolean(document.querySelector('.rail')),
      stageWidth: Math.round(document.querySelector('.stage')?.getBoundingClientRect().width || 0),
      readerWidth: scroller ? scroller.clientWidth : 0,
      columns: article ? getComputedStyle(article).columnCount : null,
      backButton: Boolean(document.querySelector('.reader-top .icon-btn')),
      pageLabel: [...document.querySelectorAll('.reader-sub span')].map((s) => s.textContent).join(' '),
    };
  });

await page.evaluate(() => {
  window.__marginMax = null;
});

await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2600);
console.log('普通窗口:', JSON.stringify(await state()));

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize());
await page.waitForTimeout(1800);
console.log('最大化:', JSON.stringify(await state()));

// 返回书架后，最大化状态下的书架页应该有导航
await page.locator('.reader-top .icon-btn').first().click();
await page.waitForTimeout(1200);
console.log('最大化下的书架:', JSON.stringify(await state()));

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].unmaximize());
await page.waitForTimeout(1200);
await page.locator('.card').first().click();
await page.waitForTimeout(2200);
console.log('还原后阅读:', JSON.stringify(await state()));
await page.screenshot({ path: 'shots/57-focus-no-rail.png', timeout: 30000 });
await app.close();

// 整屏阅读时左右留白：检查栏与窗口边缘的距离、栏宽、切边。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('inset');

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

const open = async () => {
  await page.reload();
  await page.waitForSelector('.card', { timeout: 20000 });
  await page.locator('.card').first().click();
  await page.waitForSelector('.reader-scroll', { timeout: 20000 });
  await page.waitForTimeout(2800);
};

const stat = () =>
  page.evaluate(() => {
    const scroller = document.querySelector('.reader-scroll');
    const view = scroller.getBoundingClientRect();
    const article = document.querySelector('.article');
    const cs = getComputedStyle(article);
    const padL = parseFloat(cs.paddingLeft);
    const padR = parseFloat(cs.paddingRight);
    const left = view.left + padL;
    const right = view.left + scroller.clientWidth - padR;
    const sents = [...document.querySelectorAll('.article-body p.sent')];
    const clipped = sents.filter((el) => {
      const b = el.getBoundingClientRect();
      const visible = b.right > left - 1 && b.left < right + 1;
      return visible && (b.left < left - 2 || b.right > right + 2);
    }).length;
    const lefts = [...new Set(sents.map((el) => Math.round(el.getBoundingClientRect().left)))].sort((a, b) => a - b);
    const visible = sents.filter((el) => {
      const b = el.getBoundingClientRect();
      return b.right > left - 1 && b.left < right + 1;
    });
    const maxRight = Math.max(...visible.map((el) => el.getBoundingClientRect().right));
    return {
      window: `${window.innerWidth}x${window.innerHeight}`,
      rail: Boolean(document.querySelector('.rail')),
      padLeft: Math.round(padL),
      padRight: Math.round(padR),
      firstColumnLeftGap: Math.round((lefts[0] ?? 0) - view.left),
      lastColumnRightGap: Math.round(view.left + scroller.clientWidth - maxRight),
      columns: cs.columnCount,
      colWidth: Math.round(maxRight - (lefts[0] ?? 0)),
      clipped,
    };
  });

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize());
await page.waitForTimeout(1200);
await open();
console.log('最大化:', JSON.stringify(await stat()));
await page.screenshot({ path: 'shots/60-inset-maximized.png', timeout: 30000 });

await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1920, 1080);
  win.center();
});
await page.waitForTimeout(600);
await open();
console.log('1920 普通:', JSON.stringify(await stat()));

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 860));
await page.waitForTimeout(600);
await open();
console.log('1280:', JSON.stringify(await stat()));

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 800));
await page.waitForTimeout(600);
await open();
console.log('1100:', JSON.stringify(await stat()));
await app.close();

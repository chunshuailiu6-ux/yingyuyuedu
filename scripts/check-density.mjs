// 量一下现在的信息密度：一屏能看到多少组句子（英文 + 译文）。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('density');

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

const density = () =>
  page.evaluate(() => {
    const scroller = document.querySelector('.reader-scroll');
    const view = scroller.getBoundingClientRect();
    const article = document.querySelector('.article');
    const cs = getComputedStyle(article);
    const body = getComputedStyle(document.querySelector('.article-body'));
    const zh = getComputedStyle(document.querySelector('.article-body .sent-zh'));
    const padL = parseFloat(cs.paddingLeft);
    const padR = parseFloat(cs.paddingRight);
    const left = view.left + padL;
    const right = view.left + scroller.clientWidth - padR;
    const sents = [...document.querySelectorAll('.article-body p.sent')].filter((el) => {
      const b = el.getBoundingClientRect();
      return b.width > 0 && b.left >= left - 1 && b.right <= right + 1 && b.top >= view.top && b.bottom <= view.bottom;
    });
    const firstLine = sents[0];
    const charsPerLine = firstLine
      ? Math.round((firstLine.querySelector('span')?.getBoundingClientRect().width || firstLine.getBoundingClientRect().width) / (parseFloat(body.fontSize) * 0.5))
      : 0;
    // 每一栏的宽度 = 相邻两栏左边界之差 - 间隙
    const lefts = [...new Set([...document.querySelectorAll('.article-body p.sent')].map((el) => Math.round(el.getBoundingClientRect().left)))].sort((a, b) => a - b);
    const stride = lefts.length > 1 ? lefts[1] - lefts[0] : 0;
    return {
      paged: scroller.classList.contains('is-paged'),
      clientWidth: scroller.clientWidth,
      fontSize: body.fontSize,
      lineHeight: body.lineHeight,
      zhSize: zh.fontSize,
      zhLineHeight: zh.lineHeight,
      colStride: stride,
      colWidth: stride ? Math.round(stride - parseFloat(cs.columnGap)) : Math.round(parseFloat(cs.maxWidth) || 0),
      sentencesOnScreen: sents.length,
      charsPerLine,
      pageLabel: [...document.querySelectorAll('.reader-sub span')].map((s) => s.textContent).join(' '),
      bodyTop: Math.round(sents[0] ? sents[0].getBoundingClientRect().top - view.top : 0),
    };
  });

for (const [w, h] of [
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
]) {
  await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].setSize(s[0], s[1]), [w, h]);
  await page.waitForTimeout(600);
  await page.reload();
  await page.waitForSelector('.card', { timeout: 20000 });
  await page.locator('.card').first().click();
  await page.waitForTimeout(2800);
  console.log(`${w}x${h}:`, JSON.stringify(await density()));
}

// 单栏（窄窗口）
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1180, 860));
await page.waitForTimeout(800);
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2600);
console.log('1180x860:', JSON.stringify(await density()));
await page.screenshot({ path: 'shots/54-compact-single.png', timeout: 30000 });

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1920, 1080));
await page.waitForTimeout(1200);
await page.screenshot({ path: 'shots/55-compact-3col.png', timeout: 30000 });

// 放大字号之后是不是还保持两栏
for (const size of [22, 26, 30]) {
  await page.evaluate(async (px) => {
    await window.margin.settings.set({ fontSize: px });
  }, size);
  await page.waitForTimeout(1200);
  console.log(`字号 ${size}px:`, JSON.stringify(await density()));
}
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1000, 800));
await page.waitForTimeout(1200);
console.log('1000x800（字号 30）:', JSON.stringify(await density()));
await app.close();

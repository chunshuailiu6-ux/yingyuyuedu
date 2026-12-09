// 窗口放大 / 字号放大时，一屏应该始终是两栏（只有窄到放不下才单栏）。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('cols');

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

const resize = async (w, h) => {
  await app.evaluate(({ BrowserWindow }, s) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.unmaximize();
    win.setSize(s[0], s[1]);
    win.center();
  }, [w, h]);
  await page.waitForTimeout(600);
};

const openArticle = async () => {
  await page.reload();
  await page.waitForSelector('.card', { timeout: 20000 });
  await page.locator('.card').first().click();
  await page.waitForTimeout(2600);
};

const stat = () =>
  page.evaluate(async () => {
    const scroller = document.querySelector('.reader-scroll');
    const view = scroller.getBoundingClientRect();
    const article = document.querySelector('.article');
    const cs = getComputedStyle(article);
    const padL = parseFloat(cs.paddingLeft);
    const padR = parseFloat(cs.paddingRight);
    const left = view.left + padL;
    const right = view.left + scroller.clientWidth - padR;
    const onScreen = [...document.querySelectorAll('.article-body p.sent')].filter((el) => {
      const b = el.getBoundingClientRect();
      return b.width > 0 && b.left >= left - 1 && b.right <= right + 1 && b.top >= view.top && b.bottom <= view.bottom;
    });
    const lefts = [...new Set([...document.querySelectorAll('.article-body p.sent')].map((el) => Math.round(el.getBoundingClientRect().left)))].sort((a, b) => a - b);
    const stride = lefts.length > 1 ? lefts[1] - lefts[0] : 0;
    const settings = await window.margin.settings.get();
    return {
      window: `${window.innerWidth}x${window.innerHeight}`,
      clientWidth: scroller.clientWidth,
      paged: scroller.classList.contains('is-paged'),
      columns: cs.columnCount,
      colWidth: stride ? Math.round(stride - parseFloat(cs.columnGap)) : null,
      fontSize: settings.fontSize,
      bodyFontSize: getComputedStyle(document.querySelector('.article-body')).fontSize,
      pairsOnScreen: onScreen.length,
      pageLabel: [...document.querySelectorAll('.reader-sub span')].map((s) => s.textContent).join(' '),
    };
  });

for (const [w, h] of [
  [1280, 800],
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
]) {
  await resize(w, h);
  await openArticle();
  console.log(JSON.stringify(await stat()));
}

// 字号放大（改设置后重开文章）
for (const px of [22, 26, 30]) {
  await resize(1920, 1080);
  await page.evaluate(async (size) => {
    await window.margin.settings.set({ fontSize: size });
  }, px);
  await openArticle();
  console.log(JSON.stringify(await stat()));
}

// 窄窗口（两栏放不下）应该回到单栏
await resize(980, 760);
await openArticle();
console.log(JSON.stringify(await stat()));
await app.close();

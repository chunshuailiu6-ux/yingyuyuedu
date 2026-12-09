// 验收两栏模式：每页是否按栏对齐、最后一页是否有内容被切、滚轮是否一次一页。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('paged-verify');
const TXT = path.resolve('test-pdfs/long-article.txt');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (err) => errors.push(err.message));
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push('console: ' + msg.text());
});
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (txt) => {
  const files = await window.margin.readDropped([txt]);
  for (const file of files) {
    const paragraphs = file.paragraphs || String(file.text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    await window.margin.articles.create({ title: paragraphs[0].slice(0, 40), paragraphs, source: 'probe' });
  }
}, TXT);

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1920, 1080));
await page.waitForTimeout(800);
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2600);

const state = () =>
  page.evaluate(() => {
    const scroller = document.querySelector('.reader-scroll');
    const article = document.querySelector('.article');
    const cs = getComputedStyle(article);
    const padL = parseFloat(cs.paddingLeft);
    const padR = parseFloat(cs.paddingRight);
    const view = scroller.getBoundingClientRect();
    const artLeft = article.getBoundingClientRect().left;

    // 当前页里每栏的左边界（相对文章）
    const lefts = [...new Set([...document.querySelectorAll('.article-body p.sent')].map((el) => Math.round(el.getBoundingClientRect().left - artLeft)))].sort((a, b) => a - b);
    // 可见区域（去掉左右内边距）
    const visibleLeft = view.left + padL;
    const visibleRight = view.left + scroller.clientWidth - padR;
    const clipped = [];
    for (const el of document.querySelectorAll('.article-body p.sent, .article-body p.sent-zh, .article-end')) {
      const b = el.getBoundingClientRect();
      if (!b.width && !b.height) continue;
      // 只看真正出现在可视带里的元素：整块在带外的属于别的页
      if (b.right <= visibleLeft || b.left >= visibleRight) continue;
      if (b.left < visibleLeft - 1 || b.right > visibleRight + 1) {
        clipped.push({ text: el.textContent.slice(0, 18), l: Math.round(b.left - visibleLeft), r: Math.round(visibleRight - b.right) });
      }
    }
    return {
      pageLabel: [...document.querySelectorAll('.reader-sub span')].map((s) => s.textContent).join(' '),
      progress: document.querySelector('.reader-progress')?.style.width,
      transform: cs.transform,
      colLefts: lefts.slice(0, 4),
      visibleCols: [...new Set([...document.querySelectorAll('.article-body p.sent')].map((el) => Math.round(el.getBoundingClientRect().left)))].length,
      clippedCount: clipped.length,
      clipped: clipped.slice(0, 4),
      scrollLeft: Math.round(scroller.scrollLeft),
      scrollTop: Math.round(scroller.scrollTop),
      firstVisibleText: (() => {
        const target = [...document.querySelectorAll('.article-body p.sent')].find((el) => {
          const b = el.getBoundingClientRect();
          return b.left >= visibleLeft - 1 && b.right <= visibleRight + 1 && b.top >= view.top;
        });
        return target ? target.textContent.slice(0, 30) : '';
      })(),
    };
  });

console.log('打开时:', JSON.stringify(await state()));

await page.mouse.move(900, 600);
const turns = [];
for (let i = 0; i < 8; i += 1) {
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(320);
  const s = await state();
  turns.push({ page: s.pageLabel.match(/第 \d+ \/ \d+ 页/)?.[0], progress: s.progress, clipped: s.clippedCount, first: s.firstVisibleText.slice(0, 24) });
}
console.log('滚轮逐格翻页:', JSON.stringify(turns, null, 1));

// 翻到最后一页，检查是否有内容被切
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' })));
await page.waitForTimeout(700);
const last = await state();
console.log('最后一页:', JSON.stringify(last, null, 1));
console.log(
  '最后一页底部:',
  JSON.stringify(
    await page.evaluate(() => {
      const scroller = document.querySelector('.reader-scroll');
      const view = scroller.getBoundingClientRect();
      const end = document.querySelector('.article-end').getBoundingClientRect();
      const lastSent = [...document.querySelectorAll('.article-body .sent')].pop().getBoundingClientRect();
      return {
        endInside: end.bottom <= view.bottom + 0.5 && end.right <= view.right + 0.5,
        endGapBottom: Math.round(view.bottom - end.bottom),
        endGapRight: Math.round(view.right - end.right),
        lastSentGapBottom: Math.round(view.bottom - lastSent.bottom),
      };
    })
  )
);

// 2560 宽：一页三栏
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(2560, 1400));
await page.waitForTimeout(1600);
console.log('2560 宽:', JSON.stringify(await state()));
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' })));
await page.waitForTimeout(600);
console.log(
  '2560 最后一页:',
  JSON.stringify(
    await page.evaluate(() => {
      const scroller = document.querySelector('.reader-scroll');
      const view = scroller.getBoundingClientRect();
      const end = document.querySelector('.article-end').getBoundingClientRect();
      const visible = [...document.querySelectorAll('.article-body p.sent')].filter((el) => {
        const b = el.getBoundingClientRect();
        return b.left >= view.left + 60 - 2 && b.right <= view.right - 60 + 2;
      }).length;
      return {
        label: [...document.querySelectorAll('.reader-sub span')].map((s) => s.textContent).join(' '),
        endInside: end.bottom <= view.bottom + 0.5 && end.right <= view.right + 0.5,
        visibleSentences: visible,
      };
    })
  )
);
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1920, 1080));
await page.waitForTimeout(1200);

// 回到第一页，再快速连滚 6 格
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' })));
await page.waitForTimeout(600);
for (let i = 0; i < 6; i += 1) await page.mouse.wheel(0, 120);
await page.waitForTimeout(900);
console.log('快速连滚 6 格后:', JSON.stringify((await state()).pageLabel));

// 单栏：把窗口缩窄，检查是否回到竖排滚动且进度正确
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 900));
await page.waitForTimeout(1200);
console.log('缩窄后:', JSON.stringify(await state()));

// 阅读位置在重开时能不能回到同一页
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1920, 1080));
await page.waitForTimeout(1500);
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' })));
await page.waitForTimeout(500);
await page.mouse.move(900, 600);
await page.mouse.wheel(0, 120);
await page.mouse.wheel(0, 120);
await page.waitForTimeout(700);
const before = await state();
await page.locator('.reader-top .icon-btn').first().click();
await page.waitForTimeout(1200);
await page.locator('.card').first().click();
await page.waitForTimeout(2600);
const after = await state();
console.log('翻到:', before.pageLabel, '| 重开后:', after.pageLabel, '| 进度:', after.progress);

console.log('页面错误:', JSON.stringify(errors));
await page.screenshot({ path: 'shots/51-paged-fixed.png', timeout: 30000 });
await app.close();

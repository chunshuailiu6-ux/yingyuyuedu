import { _electron as electron } from 'playwright-core';

delete process.env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ['.'], cwd: process.cwd() });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.waitForSelector('.rail');
await page.waitForTimeout(900);

const boxes = () =>
  page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
    };
    const overlaps = (a, b) => a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const grid = r('.lib-grid');
    const aside = r('.lib-aside');
    const cards = Array.from(document.querySelectorAll('.card')).map((el) => Math.round(el.getBoundingClientRect().height));
    return {
      size: { w: innerWidth, h: innerHeight },
      inner: r('.view-inner'),
      head: r('.page-head'),
      grid,
      aside,
      gridAsideOverlap: overlaps(grid, aside),
      asideInsideStage: aside ? aside.x + aside.w <= (r('.stage')?.x || 0) + (r('.stage')?.w || 0) : null,
      cardHeights: cards,
      cardsOutsideGrid: Array.from(document.querySelectorAll('.card')).some((el) => {
        const b = el.getBoundingClientRect();
        const g = document.querySelector('.lib-grid').getBoundingClientRect();
        return b.right > g.right + 1 || b.bottom > g.bottom + 1;
      }),
      clippedText: Array.from(document.querySelectorAll('.card-title, .aside-continue-title, .aside-item-term')).filter(
        (el) => el.scrollWidth > el.clientWidth + 2
      ).length,
    };
  });

console.log('LIBRARY 1340:', JSON.stringify(await boxes()));

await page.locator('.card').first().click();
await page.waitForSelector('.article-body p');
await page.waitForTimeout(900);

const reader = () =>
  page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
    };
    const insp = document.querySelector('.inspector');
    return {
      body: r('.article-body'),
      bodyFont: getComputedStyle(document.querySelector('.article-body')).fontSize,
      inspector: r('.inspector'),
      inspectorPosition: insp ? getComputedStyle(insp).position : null,
      topBar: r('.reader-top'),
      viewport: { w: innerWidth, h: innerHeight },
    };
  });

console.log('READER closed 1340:', JSON.stringify(await reader()));

await page.locator('.reader-top .icon-btn').last().click();
await page.waitForTimeout(700);
console.log('READER open 1340:', JSON.stringify(await reader()));

// narrow window: the inspector should float over the page instead of squeezing it
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1040, 720));
await page.waitForTimeout(900);
console.log('READER open 1040:', JSON.stringify(await reader()));
await page.screenshot({ path: 'shots/qa-narrow-reader.png', animations: 'disabled' });

// selection toolbar + word card must stay inside the viewport
await page.evaluate(() => {
  const paragraphs = Array.from(document.querySelectorAll('.article-body p'));
  for (const p of paragraphs) {
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const i = node.textContent.indexOf(' ');
      if (i > 0) {
        const word = node.textContent.slice(0, i);
        const range = document.createRange();
        range.setStart(node, 0);
        range.setEnd(node, word.length);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        p.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        return;
      }
    }
  }
});
await page.waitForSelector('.wordcard', { timeout: 8000 });
await page.waitForTimeout(1200);
const card = await page.evaluate(() => {
  const el = document.querySelector('.wordcard');
  const b = el.getBoundingClientRect();
  return {
    x: Math.round(b.x),
    y: Math.round(b.y),
    w: Math.round(b.width),
    h: Math.round(b.height),
    insideX: b.x >= 0 && b.x + b.width <= innerWidth,
    insideY: b.y >= 0 && b.y + b.height <= innerHeight,
    brief: (el.querySelector('.wc-brief') || {}).textContent,
  };
});
console.log('WORDCARD @1040:', JSON.stringify(card));
await page.screenshot({ path: 'shots/qa-narrow-wordcard.png', animations: 'disabled' });

await app.close();

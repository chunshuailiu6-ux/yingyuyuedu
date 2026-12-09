// 两栏模式下选中、划线、点词、只显示英文是否仍然正常。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('paged-interact');
const TXT = path.resolve('test-pdfs/long-article.txt');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
const errors = [];
page.on('pageerror', (err) => errors.push(err.message));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(800);
await page.evaluate(async (txt) => {
  const files = await window.margin.readDropped([txt]);
  for (const file of files) {
    const paragraphs = file.paragraphs || String(file.text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    await window.margin.articles.create({ title: paragraphs[0].slice(0, 40), paragraphs, source: 'probe' });
  }
}, TXT);
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1920, 1080));
await page.waitForTimeout(700);
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2600);

// 翻到第 2 页
await page.mouse.move(900, 600);
await page.mouse.wheel(0, 120);
await page.waitForTimeout(700);
console.log('页码:', await page.evaluate(() => [...document.querySelectorAll('.reader-sub span')].map((s) => s.textContent).join(' ')));

// 在第 2 页上选中一个词
const selected = await page.evaluate(() => {
  for (const p of document.querySelectorAll('.article-body p.sent')) {
    const b = p.getBoundingClientRect();
    if (b.left < 60 || b.right > window.innerWidth - 20 || b.top < 200) continue;
    const text = p.textContent || '';
    if (text.length < 20) continue;
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const i = node.textContent.indexOf('column');
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(node, i);
      r.setEnd(node, i + 6);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      return b.left > 0 ? 'ok:column' : 'ok';
    }
  }
  return 'not-found';
});
console.log('选中:', selected);
await page.waitForTimeout(900);
console.log(
  '工具栏:',
  JSON.stringify(
    await page.evaluate(() => ({
      visible: Boolean(document.querySelector('.toolbar')),
      swatches: document.querySelectorAll('.toolbar .swatch').length,
      buttons: [...document.querySelectorAll('.toolbar .tb-btn')].map((b) => b.textContent.trim() || b.title),
    }))
  )
);

// 划线
const before = await page.evaluate(
  () => document.querySelectorAll('.article-body [class*="hl-"]:not([class*="hl-note"]):not(.hl-pop)').length
);
const swatch = page.locator('.toolbar .swatch').nth(1);
if (await swatch.count()) {
  await swatch.click();
  await page.waitForTimeout(1200);
}
console.log(
  '划线数:',
  before,
  '→',
  await page.evaluate(
    () => document.querySelectorAll('.article-body [class*="hl-"]:not([class*="hl-note"]):not(.hl-pop)').length
  )
);

// 双击一个词，看词卡
const wordPoint = await page.evaluate(() => {
  for (const p of document.querySelectorAll('.article-body p.sent')) {
    const b = p.getBoundingClientRect();
    if (b.left < 100 || b.right > window.innerWidth - 100 || b.top < 220 || b.bottom > window.innerHeight - 100) continue;
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const i = node.textContent.search(/[A-Za-z]{5,}/);
      if (i < 0) continue;
      const r = document.createRange();
      r.setStart(node, i);
      r.setEnd(node, i + 5);
      const rect = r.getBoundingClientRect();
      if (!rect.width) continue;
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2), word: node.textContent.slice(i, i + 5) };
    }
  }
  return null;
});
console.log('取词位置:', JSON.stringify(wordPoint));
if (wordPoint) {
  await page.mouse.dblclick(wordPoint.x, wordPoint.y);
  await page.waitForTimeout(2200);
}
console.log(
  '词卡:',
  JSON.stringify(
    await page.evaluate(() => {
      const card = document.querySelector('.wordcard');
      return {
        open: Boolean(card),
        headword: card?.querySelector('.wc-word, h3, .wc-head')?.textContent || '',
        brief: card?.querySelector('.wc-brief')?.textContent || '',
      };
    })
  )
);

// 只看英文
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
await page.evaluate(() => document.querySelectorAll('.reader-tools .icon-btn')[0]?.click());
await page.waitForTimeout(700);
const toggle = page.locator('.pref-toggle').first();
const zhBefore = await page.evaluate(() => document.querySelectorAll('.article-body .sent-zh').length);
if (await toggle.count()) {
  await toggle.click();
  await page.waitForTimeout(1800);
}
console.log(
  '只看英文:',
  JSON.stringify(
    await page.evaluate(() => ({
      zhBefore: 0,
      zhAfter: document.querySelectorAll('.article-body .sent-zh').length,
      paged: document.querySelector('.reader-scroll')?.classList.contains('is-paged'),
      pageLabel: [...document.querySelectorAll('.reader-sub span')].map((s) => s.textContent).join(' '),
      clipped: [...document.querySelectorAll('.article-body p.sent')].filter((el) => {
        const b = el.getBoundingClientRect();
        return b.left >= 60 && b.width > 0 && b.right > window.innerWidth - 60;
      }).length,
    }))
  ),
  '中文行数(前):',
  zhBefore
);
await page.screenshot({ path: 'shots/52-paged-english-only.png', timeout: 30000 });
console.log('页面错误:', JSON.stringify(errors));
await app.close();

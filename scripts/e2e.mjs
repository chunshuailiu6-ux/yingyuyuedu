import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

const OUT = 'shots';
fs.mkdirSync(OUT, { recursive: true });
delete process.env.ELECTRON_RUN_AS_NODE;

// 独立 profile，绝不动真实数据
const PROFILE = prepareProfile('e2e');

// Start from a clean profile so the seeded sample article is the first card and
// the run is repeatable.

const logs = [];

async function launch() {
  const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
  const page = await app.firstWindow();
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') logs.push(`[${msg.type()}] ${msg.text()}`);
  });
  page.on('pageerror', (err) => logs.push(`[pageerror] ${err.message}`));
  await page.waitForSelector('.rail', { timeout: 20000 });
  await page.waitForTimeout(1200);
  return { app, page };
}

const shot = async (page, name) => {
  await page.waitForTimeout(400);
  try {
    await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 15000, animations: 'disabled' });
    console.log('shot', name);
  } catch (err) {
    console.log('shot FAILED', name, String(err).split('\n')[0]);
  }
};

const selectWord = (page, word, eventName = 'mouseup') =>
  page.evaluate(
    ({ word, eventName }) => {
      const paragraphs = Array.from(document.querySelectorAll('.article-body p'));
      for (const p of paragraphs) {
        const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          const i = node.textContent.indexOf(word);
          if (i >= 0) {
            const r = document.createRange();
            r.setStart(node, i);
            r.setEnd(node, i + word.length);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(r);
            p.dispatchEvent(new MouseEvent(eventName, { bubbles: true }));
            return `ok:${paragraphs.indexOf(p)}`;
          }
        }
      }
      return 'not-found';
    },
    { word, eventName }
  );

let { app, page } = await launch();

try {
  await shot(page, '01-library');

  await page.locator('.card').first().click();
  await page.waitForSelector('.article-body p', { timeout: 10000 });
  await page.waitForTimeout(1400);
  await shot(page, '02-reader');

  const geometry = await page.evaluate(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), w: Math.round(r.width) };
    };
    return {
      head: box('.article-head'),
      body: box('.article-body'),
      title: box('.article-title'),
      article: box('.article'),
      bodyFont: getComputedStyle(document.querySelector('.article-body')).fontFamily,
      bodySize: getComputedStyle(document.querySelector('.article-body')).fontSize,
      titleFont: getComputedStyle(document.querySelector('.article-title')).fontFamily,
    };
  });
  console.log('geometry:', JSON.stringify(geometry));

  console.log('select resilient:', await selectWord(page, 'resilient'));
  await page.waitForSelector('.toolbar .swatch', { timeout: 5000 });
  await shot(page, '03-selection-toolbar');
  await page.locator('.swatch[data-color="sage"]').click();
  await page.waitForTimeout(700);
  await shot(page, '04-highlighted');

  console.log('dblclick attention:', await selectWord(page, 'attention', 'dblclick'));
  await page.waitForSelector('.wordcard', { timeout: 6000 });
  await page.waitForFunction(
    () => {
      const el = document.querySelector('.wordcard .wc-brief');
      return el && el.textContent && el.textContent.trim().length > 0;
    },
    { timeout: 20000 }
  );
  await shot(page, '05-wordcard');
  console.log('translation:', await page.locator('.wordcard .wc-brief').textContent());

  await page.locator('.wordcard .wc-actions button').first().click();
  await page.waitForTimeout(900);

  await page.locator('.wordcard').getByText('详情').click();
  await page.waitForSelector('.inspector .trans-query', { timeout: 8000 });
  await page.waitForTimeout(1400);
  await shot(page, '06-inspector');

  // favorite a full phrase too
  console.log('select phrase:', await selectWord(page, 'willing to be detained'));
  await page.waitForSelector('.toolbar', { timeout: 5000 });
  await page.locator('.toolbar .tb-btn').nth(1).click();
  await page.waitForTimeout(1200);

  await page.locator('.insp-head .icon-btn').click();
  await page.waitForTimeout(400);
  await page.locator('mark.hl').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  await page.locator('mark.hl').first().click();
  if (!(await page.locator('.hl-pop .note-input').isVisible().catch(() => false))) {
    await page.locator('mark.hl').first().click();
  }
  await page.waitForSelector('.hl-pop .note-input', { timeout: 6000 });
  await page.locator('.hl-pop .note-input').fill('这里形容一种「能复原的韧性」，不是物理弹性。');
  await page.locator('.article-title').click();
  await page.waitForTimeout(700);
  await shot(page, '07-note');

  // go back, then import by drag & drop (markdown)
  await page.locator('.reader-top .icon-btn').first().click();
  await page.waitForTimeout(900);
  const dropped = await page.evaluate(async () => {
    const content =
      '# A Short Note on Reading\n\nReading **slowly** is a skill, not a mood. The eye moves, the mind lags behind, and that lag is where understanding happens.\n\n- Pay attention to rhythm.\n- Keep a pencil in hand.\n- Reread the difficult paragraph, twice.';
    const file = new File([content], 'reading-note.md', { type: 'text/markdown' });
    const dt = new DataTransfer();
    dt.items.add(file);
    const target = document.querySelector('.app');
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    return 'dropped';
  });
  console.log('drop:', dropped);
  await page.waitForTimeout(2200);
  await shot(page, '08-dropped-article');

  // paste import a third article
  await page.locator('.reader-top .icon-btn').first().click();
  await page.waitForTimeout(800);
  await page.locator('.page-actions .btn').first().click();
  await page.waitForSelector('.modal', { timeout: 5000 });
  await page.locator('.modal input.field').fill('Serendipity at the Bookshop');
  await page.locator('.modal textarea.field').fill(
    'The bookshop on the corner had no system at all, and that was precisely its charm. You did not find the book you came for; you found the book you did not know you needed.\n\nSerendipity is not luck. It is a kind of readiness — the willingness to be interrupted by something better than your plan.\n\nShe left with three volumes and no list, and for the rest of the week the sentences she had stumbled on kept returning to her, unbidden.'
  );
  await shot(page, '09-import-dialog');
  await page.locator('.modal-foot .btn-primary').click();
  await page.waitForTimeout(1600);
  await shot(page, '10-pasted-article');

  await page.locator('.rail-nav .nav-item').nth(2).click();
  await page.waitForTimeout(1400);
  await shot(page, '11-notes');

  await page.locator('.rail-nav .nav-item').nth(1).click();
  await page.waitForTimeout(900);
  await shot(page, '12-favorites');

  await page.locator('.rail-foot .nav-item').click();
  await page.waitForTimeout(700);
  await shot(page, '13-settings');
  await page.locator('.segmented button').nth(1).click();
  await page.waitForTimeout(800);
  await shot(page, '14-night-settings');

  await page.locator('.rail-nav .nav-item').first().click();
  await page.waitForTimeout(900);
  await shot(page, '15-night-library');

  const qa = await page.evaluate(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const overflow = [];
    document.querySelectorAll('.view-inner *').forEach((el) => {
      if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX === 'visible') {
        overflow.push(`${el.className || el.tagName}: ${el.scrollWidth}>${el.clientWidth}`);
      }
    });
    return {
      viewport: { w: innerWidth, h: innerHeight },
      bodyScroll: { w: document.body.scrollWidth, h: document.body.scrollHeight },
      theme: document.documentElement.dataset.theme,
      fontsOk: {
        fraunces: document.fonts.check('24px Fraunces'),
        newsreader: document.fonts.check('16px Newsreader'),
        mono: document.fonts.check('12px "IBM Plex Mono"'),
        sans: document.fonts.check('14px "IBM Plex Sans"'),
      },
      cards: document.querySelectorAll('.card').length,
      rail: box('.rail'),
      stage: box('.stage'),
      aside: box('.lib-aside'),
      overflow: overflow.slice(0, 8),
    };
  });
  console.log('QA:', JSON.stringify(qa, null, 2));

  // ------------------------------------------------------ persistence check
  await app.close();
  ({ app, page } = await launch());
  const persisted = await page.evaluate(() => ({
    cards: document.querySelectorAll('.card').length,
    titles: Array.from(document.querySelectorAll('.card-title')).map((el) => el.textContent),
  }));
  console.log('persisted after restart:', JSON.stringify(persisted));
  await shot(page, '16-restart');

  console.log('--- console ---');
  console.log(logs.join('\n') || '(none)');
} finally {
  if (app) await app.close().catch(() => undefined);
}

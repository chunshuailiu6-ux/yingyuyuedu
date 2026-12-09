import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;

// 独立 profile，绝不动真实数据
const PROFILE = prepareProfile('probe-hl');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
const logs = [];
page.on('console', (m) => {
  if (m.type() === 'error') logs.push(`[error] ${m.text()}`);
});
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForSelector('.card', { timeout: 20000 });
await page.waitForTimeout(800);
await page.locator('.card').first().click();
await page.waitForSelector('.article-body .sent', { timeout: 15000 });
await page.waitForTimeout(1200);

// select from the middle of the first sentence into the second sentence
const selected = await page.evaluate(() => {
  const sents = Array.from(document.querySelectorAll('.sent[data-pi]')).filter(
    (el) => el.dataset.pi === '0'
  );
  const a = document.createTreeWalker(sents[0], NodeFilter.SHOW_TEXT).nextNode();
  const b = document.createTreeWalker(sents[1], NodeFilter.SHOW_TEXT).nextNode();
  const range = document.createRange();
  range.setStart(a, 6);
  range.setEnd(b, 12);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  document.querySelector('.article-body').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  return { sents: sents.length, text: sel.toString().slice(0, 80) };
});
await page.waitForTimeout(500);
console.log('selected:', JSON.stringify(selected));

await page.locator('.toolbar .swatch').first().click();
await page.waitForTimeout(900);

const saved = await page.evaluate(async () => {
  const id = location.hash || '';
  const articles = await window.margin.articles.list();
  const first = await window.margin.articles.get(articles[0].id);
  return {
    highlights: first.highlights.map((h) => ({ pi: h.pi, start: h.start, end: h.end, text: h.text })),
    paragraphStart: first.paragraphs[0].slice(0, 30),
    slice: first.highlights[0]
      ? first.paragraphs[first.highlights[0].pi].slice(first.highlights[0].start, first.highlights[0].end)
      : null,
    marks: Array.from(document.querySelectorAll('mark.hl')).map((m) => m.textContent),
    hash: id,
  };
});
console.log('stored:', JSON.stringify(saved.highlights));
console.log('slice match:', saved.slice === saved.highlights[0]?.text);
console.log('marks:', JSON.stringify(saved.marks));
console.log('--- console ---', logs.length ? logs.join('\n') : '(none)');
await app.close();

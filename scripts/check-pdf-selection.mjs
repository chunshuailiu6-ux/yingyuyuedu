// 选区不重影、单词高亮只亮那个词
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const source = path.join(process.env.APPDATA, 'Margin', 'data', 'pdfs', 'c73c5e67-9378-4484-870d-fe180bf2a637.pdf');
const copy = path.join(os.tmpdir(), 'exam-sel.pdf');
fs.copyFileSync(source, copy);
const PROFILE = prepareProfile('pdf-select');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.rail', { timeout: 25000 });
const articleId = await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  const article = await window.margin.articles.create({
    title: imported.name.replace(/\.pdf$/i, ''),
    paragraphs: imported.paragraphs,
    source: imported.name,
    pages: imported.pages,
    kind: imported.kind,
    pdfFile: imported.pdfFile,
  });
  return article.id;
}, copy);
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1500, 1000);
  win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-run', { timeout: 120000 });
await page.evaluate(() => {
  document.querySelector('.pdf-page[data-page="1"]')?.scrollIntoView({ block: 'start' });
});
await page.waitForTimeout(2000);

// 选一个单词（用真实鼠标拖动，模拟用户）
const word = await page.evaluate(() => {
  const runs = [...document.querySelectorAll('.pdf-page[data-page="1"] .pdf-run')];
  for (const run of runs) {
    const node = run.firstChild;
    if (!node || node.nodeType !== 3) continue;
    const match = /[A-Za-z]{5,}/.exec(node.textContent || '');
    if (!match) continue;
    const range = document.createRange();
    range.setStart(node, match.index);
    range.setEnd(node, match.index + match[0].length);
    const box = range.getBoundingClientRect();
    if (box.top < 200 || box.bottom > window.innerHeight - 200) continue;
    return { left: box.left, right: box.right, y: box.top + box.height / 2, text: match[0] };
  }
  return null;
});
console.log('目标词', JSON.stringify(word));
await page.mouse.move(word.left + 1, word.y);
await page.mouse.down();
await page.mouse.move(word.right - 1, word.y, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(600);

const sel = await page.evaluate(() => {
  const rects = [...document.querySelectorAll('.pdf-sel-layer .pdf-sel')].map((el) => {
    const r = el.getBoundingClientRect();
    return { left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) };
  });
  const native = getComputedStyle(document.documentElement).getPropertyValue('--x');
  const selStyle = document.querySelector('.pdf-lines');
  return {
    selectionText: window.getSelection()?.toString().trim(),
    bands: rects,
    nativeSelectionBg: (() => {
      const span = document.querySelector('.pdf-page[data-page="1"] .pdf-run');
      return span ? getComputedStyle(span, '::selection').backgroundColor : null;
    })(),
    toolbar: [...document.querySelectorAll('.sel-toolbar button, .toolbar button')].map((b) => (b.title || b.textContent || '').trim()),
    native,
  };
});
console.log('选区:', JSON.stringify(sel));

// 高亮这个单词
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.sel-toolbar button, .toolbar button')].find((b) => (b.title || b.textContent || '').includes('高亮'));
  btn?.click();
});
await page.waitForTimeout(900);
const info = await page.evaluate(async (id) => {
  const full = await window.margin.articles.get(id);
  const hl = full.highlights[0];
  return {
    highlights: full.highlights.length,
    text: hl?.text,
    rects: (hl?.rects || []).map((r) => ({ w: Number((r.w * 1).toFixed(4)), h: Number((r.h * 1).toFixed(4)) })),
    painted: document.querySelectorAll('.pdf-hl-layer .pdf-hl').length,
    paintedWidths: [...document.querySelectorAll('.pdf-hl-layer .pdf-hl')].map((el) => Math.round(el.getBoundingClientRect().width)),
  };
}, articleId);
console.log('高亮:', JSON.stringify(info));
await page.screenshot({ path: 'shots/105-selection-precise.png', timeout: 60000 });
await app.close();

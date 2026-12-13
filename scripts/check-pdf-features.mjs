// 扫描页 + 文字版的双击查词、高亮持久化
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const source = path.join(process.env.APPDATA, 'Margin', 'data', 'pdfs', 'c73c5e67-9378-4484-870d-fe180bf2a637.pdf');
const copy = path.join(os.tmpdir(), 'exam-word.pdf');
fs.copyFileSync(source, copy);
const PROFILE = prepareProfile('pdf-word-ocr');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.rail', { timeout: 25000 });
const articleId = await page.evaluate(async ([exam, scan]) => {
  let firstId = '';
  for (const file of [exam, scan]) {
    const [imported] = await window.margin.readDropped([file]);
    const article = await window.margin.articles.create({
      title: imported.name.replace(/\.pdf$/i, ''),
      paragraphs: imported.paragraphs,
      source: imported.name,
      pages: imported.pages,
      kind: imported.kind,
      pdfFile: imported.pdfFile,
    });
    if (!firstId) firstId = article.id;
  }
  return firstId;
}, [copy, path.resolve('test-pdfs/scanned.pdf')]);
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1500, 1000);
  win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card', { hasText: 'exam-word' }).first().click();
await page.waitForSelector('.pdf-run', { timeout: 120000 });
await page.waitForTimeout(2000);

// 双击一个真词
const point = await page.evaluate(() => {
  // 先滚到第一个有英文词的块，保证它在视口里（不然鼠标点不到）
  const runs = [...document.querySelectorAll('.pdf-page .pdf-run')];
  const candidate = runs.find((el) => /[A-Za-z]{4,}/.test(el.textContent || ''));
  candidate?.scrollIntoView({ block: 'center' });
  for (const run of runs) {
    const rect0 = run.getBoundingClientRect();
    if (rect0.top < 120 || rect0.bottom > window.innerHeight - 80) continue;
    const node = run.firstChild;
    if (!node || node.nodeType !== Node.TEXT_NODE) continue;
    const text = node.textContent || '';
    const match = /[A-Za-z]{4,}/.exec(text);
    if (!match) continue;
    const range = document.createRange();
    range.setStart(node, match.index);
    range.setEnd(node, match.index + match[0].length);
    const rect = range.getBoundingClientRect();
    if (rect.width < 2) continue;
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, text: match[0] };
  }
  return null;
});
if (point) {
  await page.mouse.dblclick(point.x, point.y);
  await page.waitForTimeout(1800);
  const card = await page.evaluate(() => {
    const el = document.querySelector('.wordcard');
    return el
      ? {
          head: el.querySelector('.wordcard-word')?.textContent?.trim(),
          phonetic: el.querySelector('.wordcard-phonetic')?.textContent?.trim(),
          body: el.textContent?.trim().slice(0, 70),
        }
      : null;
  });
  console.log('双击查词:', point.text, '→', JSON.stringify(card));
  await page.screenshot({ path: 'shots/99-word-on-pdf.png', timeout: 60000 });
}

// 选中一句 → 高亮 → 存盘 → 重开后还在
await page.evaluate(() => {
  const run = [...document.querySelectorAll('.pdf-page .pdf-run')].find((el) => (el.textContent || '').length > 40);
  if (!run) return;
  const range = document.createRange();
  range.selectNodeContents(run);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  run.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
});
await page.waitForTimeout(600);
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.sel-toolbar button, .toolbar button')].find((b) => (b.title || b.textContent || '').includes('高亮'));
  btn?.click();
});
await page.waitForTimeout(900);
const saved = await page.evaluate(async (id) => {
  const full = await window.margin.articles.get(id);
  return { highlights: full.highlights.length, rects: (full.highlights[0]?.rects || []).length, quote: (full.highlights[0]?.quote || '').slice(0, 40) };
}, articleId);
const painted = await page.evaluate(() => document.querySelectorAll('.pdf-hl-layer .pdf-hl').length);
console.log('高亮:', JSON.stringify(saved), '画出', painted);
await page.screenshot({ path: 'shots/100-highlight-on-pdf.png', timeout: 60000 });
await app.close();

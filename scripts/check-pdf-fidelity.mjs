// 大改造之后的验收：页面是 PDF 原图（字体/括号/横线都在），文字层透明，
// 查词、选中、高亮、翻译都挂在上面，翻页/开面板页面不动
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const source = path.join(process.env.APPDATA, 'Margin', 'data', 'pdfs', 'c73c5e67-9378-4484-870d-fe180bf2a637.pdf');
const copy = path.join(os.tmpdir(), 'exam-fidelity.pdf');
fs.copyFileSync(source, copy);
const PROFILE = prepareProfile('pdf-fidelity');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.rail', { timeout: 25000 });
const articleId = await page.evaluate(async ([exam, text]) => {
  let firstId = '';
  for (const file of [exam, text]) {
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
}, [copy, path.resolve('test-pdfs/text-and-image.pdf')]);
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1500, 1000);
  win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card', { hasText: 'exam-fidelity' }).first().click();
await page.waitForSelector('.pdf-page', { timeout: 120000 });
await page.waitForTimeout(2500);

// 1) 原来的排版是不是真在图上：拿画布像素量「有墨」的横向延伸（横线、表格线）
const fidelity = await page.evaluate(() => {
  const pageEl = document.querySelector('.pdf-page');
  const canvas = pageEl?.querySelector('canvas');
  const runs = [...document.querySelectorAll('.pdf-page .pdf-run')];
  const runStyle = runs[0] ? getComputedStyle(runs[0]) : null;
  let ink = 0;
  let darkRows = 0;
  let width = 0;
  let height = 0;
  if (canvas) {
    width = canvas.width;
    height = canvas.height;
    const ctx = canvas.getContext('2d');
    const data = ctx.getImageData(0, 0, width, height).data;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 200) ink += 1;
    // 只取中间一列附近，数「整行都偏暗」的行——横线是这个特征
    const column = Math.round(width * 0.5);
    for (let y = 0; y < height; y += 1) {
      const offset = (y * width + column) * 4;
      if (data[offset] < 200) darkRows += 1;
    }
  }
  return {
    canvas: Boolean(canvas),
    canvasSize: [width, height],
    inkRatio: Number((ink / (width * height)).toFixed(4)),
    darkRowsInMiddle: darkRows,
    runs: runs.length,
    runColor: runStyle?.color,
    runFontSize: runStyle?.fontSize,
    pageRect: pageEl ? [Math.round(pageEl.getBoundingClientRect().width), Math.round(pageEl.getBoundingClientRect().height)] : null,
  };
});
console.log('原图保真:', JSON.stringify(fidelity));

// 2) 双击查词
const wordBox = await page.evaluate(() => {
  const run = [...document.querySelectorAll('.pdf-page .pdf-run')].find((el) => /[A-Za-z]{4,}/.test(el.textContent || ''));
  if (!run) return null;
  const rect = run.getBoundingClientRect();
  return { x: rect.left + 12, y: rect.top + rect.height / 2, text: run.textContent?.slice(0, 20) };
});
if (wordBox) {
  await page.mouse.dblclick(wordBox.x, wordBox.y);
  await page.waitForTimeout(1500);
  const card = await page.evaluate(() => {
    const el = document.querySelector('.wordcard, .word-card');
    return el ? el.textContent?.slice(0, 60) : null;
  });
  console.log('双击查词:', wordBox.text, '→', card);
}

// 3) 选中一句 → 工具栏 → 高亮
const before = await page.evaluate(() => {
  const el = document.querySelector('.pdf-scroll');
  const node = document.querySelector('.pdf-page');
  return { scrollTop: el?.scrollTop, pageTop: Math.round(node?.getBoundingClientRect().top || 0) };
});
await page.evaluate(() => {
  const runs = [...document.querySelectorAll('.pdf-page .pdf-run')];
  const first = runs.find((el) => (el.textContent || '').length > 30);
  if (!first) return;
  const range = document.createRange();
  range.selectNodeContents(first);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  first.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
});
await page.waitForTimeout(700);
const toolbar = await page.evaluate(() => {
  const el = document.querySelector('.sel-toolbar, .pdf-toolbar, .toolbar');
  return el ? [...el.querySelectorAll('button')].map((b) => (b.title || b.textContent || '').trim().slice(0, 6)) : null;
});
console.log('选中工具栏:', JSON.stringify(toolbar));
await page.screenshot({ path: 'shots/98-pdf-fidelity.png', timeout: 60000 });

// 4) 开翻译面板，页面不许动
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => (b.title || '').includes('翻译'));
  btn?.click();
});
await page.waitForTimeout(1200);
const after = await page.evaluate(() => {
  const el = document.querySelector('.pdf-scroll');
  const node = document.querySelector('.pdf-page');
  return { scrollTop: el?.scrollTop, pageTop: Math.round(node?.getBoundingClientRect().top || 0) };
});
console.log('开面板前后:', JSON.stringify({ before, after }));
console.log('文章状态:', JSON.stringify(await page.evaluate(async (id) => {
  const full = await window.margin.articles.get(id);
  return { kind: full.kind, pages: full.pages, highlights: full.highlights.length, words: full.wordCount };
}, articleId)));
await app.close();

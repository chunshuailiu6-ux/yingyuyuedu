// 扫描件识别后：选中 → 高亮 → 双击查词 → 重开走缓存
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-interact');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
const created = await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  const article = await window.margin.articles.create({
    title: imported.title, paragraphs: imported.paragraphs, source: imported.name,
    pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile,
  });
  return article.id;
}, path.resolve('test-pdfs/scanned.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-ocr', { timeout: 120000 });
await page.waitForTimeout(500);

// 选一句
const picked = await page.evaluate(() => {
  const words = [...document.querySelectorAll('.pdf-ocr .pdf-ocr-word')];
  const start = words.findIndex((w) => w.textContent.trim() === 'Every');
  const range = document.createRange();
  range.setStart(words[start].firstChild, 0);
  range.setEnd(words[start + 5].firstChild, words[start + 5].textContent.trim().length);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  document.querySelector('.pdf-scroll').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  return { text: sel.toString().trim(), boxes: range.getClientRects().length };
});
console.log('选中:', JSON.stringify(picked));
await page.waitForSelector('.toolbar', { timeout: 8000 });

// 高亮
await page.locator('.swatch[data-color="sage"]').click();
await page.waitForTimeout(600);
const hl = await page.evaluate(() => {
  const boxes = [...document.querySelectorAll('.pdf-hl')].map((el) => {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  });
  return { count: boxes.length, boxes: boxes.slice(0, 4) };
});
console.log('高亮:', JSON.stringify(hl));

// 双击第一个词
const dbl = await page.evaluate(() => {
  const word = [...document.querySelectorAll('.pdf-ocr .pdf-ocr-word')].find((w) => w.textContent.trim() === 'Languages');
  const r = word.getBoundingClientRect();
  const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  return { hit: el.className, box: { x: Math.round(r.left), y: Math.round(r.top) } };
});
await page.waitForTimeout(1200);
const card = await page.evaluate(() => document.querySelector('.wordcard .wc-term')?.textContent || null);
console.log('双击:', JSON.stringify(dbl), '词卡:', JSON.stringify(card));

// 缓存文件
const cachePath = path.join(PROFILE, 'data', 'ocr', `${created}.json`);
const hasCache = fs.existsSync(cachePath);
console.log('缓存:', hasCache, hasCache ? Object.keys(JSON.parse(fs.readFileSync(cachePath, 'utf8')).pages || {}) : '');

// 重开：应当秒出（走缓存）
await page.locator('.icon-btn[title="返回书架"]').click();
await page.waitForTimeout(600);
const t0 = Date.now();
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-ocr', { timeout: 20000 });
console.log('重开耗时(秒):', ((Date.now() - t0) / 1000).toFixed(1), '词数:', await page.evaluate(() => document.querySelectorAll('.pdf-ocr .pdf-ocr-word').length));
await page.screenshot({ path: 'shots/78-scan-ocr.png', timeout: 60000 });
await app.close();

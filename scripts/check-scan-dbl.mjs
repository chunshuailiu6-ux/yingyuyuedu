// 真双击（不是合成事件）在扫描件识别出来的文字上：应该弹词卡
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-dbl');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({
    title: imported.title, paragraphs: imported.paragraphs, source: imported.name,
    pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile,
  });
}, path.resolve('test-pdfs/scanned.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-run-ocr', { timeout: 120000 });
await page.waitForTimeout(800);
const spot = await page.evaluate(() => {
  const word = [...document.querySelectorAll('.pdf-run-ocr')].find((w) => w.textContent.trim() === 'Languages');
  if (!word) return null;
  const r = word.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
await page.mouse.dblclick(spot.x, spot.y);
await page.waitForTimeout(1500);
const card = await page.evaluate(() => {
  const el = document.querySelector('.wordcard');
  return el ? { term: el.querySelector('.wc-term')?.textContent, ctx: (el.querySelector('.wc-ctx')?.textContent || '').slice(0, 60) } : null;
});
console.log('双击位置', JSON.stringify(spot), '词卡', JSON.stringify(card));
await page.screenshot({ path: 'shots/84-scan-wordcard.png', timeout: 60000 });
await app.close();

// 客观验证 OCR 文字框压在扫描字上：框内深色像素比例 vs 下移半个字高的对照框
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-align');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, path.resolve('test-pdfs/scanned.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-ocr', { timeout: 120000 });
await page.waitForTimeout(800);

const measure = async () => page.evaluate(() => {
  const host = document.querySelector('.pdf-page');
  const canvas = host.querySelector('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const hostRect = host.getBoundingClientRect();
  const kx = canvas.width / hostRect.width;
  const ky = canvas.height / hostRect.height;
  const words = [...host.querySelectorAll('.pdf-ocr-word')].slice(0, 40);
  const ink = (rect) => {
    const x = Math.max(0, Math.round((rect.left - hostRect.left) * kx));
    const y = Math.max(0, Math.round((rect.top - hostRect.top) * ky));
    const w = Math.max(1, Math.round(rect.width * kx));
    const h = Math.max(1, Math.round(rect.height * ky));
    if (x + w > canvas.width || y + h > canvas.height) return null;
    const data = ctx.getImageData(x, y, w, h).data;
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11 < 140) dark += 1;
    }
    return dark / (w * h);
  };
  let inBox = 0;
  let control = 0;
  let counted = 0;
  for (const word of words) {
    const r = word.getBoundingClientRect();
    const a = ink(r);
    const b = ink({ left: r.left, top: r.top + r.height * 0.55, width: r.width, height: r.height });
    if (a == null || b == null) continue;
    inBox += a;
    control += b;
    counted += 1;
  }
  return { counted, inBox: +(inBox / Math.max(1, counted)).toFixed(3), control: +(control / Math.max(1, counted)).toFixed(3) };
});

const at100 = await measure();
await page.evaluate(() => {
  document.querySelector('.pdf-scroll').dispatchEvent(new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true }));
});
await page.waitForTimeout(1200);
const atZoom = await page.evaluate(() => Number(document.querySelector('.pdf-reader')?.dataset.zoom || 0));
const at175 = await measure();
console.log('100%:', JSON.stringify(at100), '放大后', atZoom, JSON.stringify(at175));
await app.close();

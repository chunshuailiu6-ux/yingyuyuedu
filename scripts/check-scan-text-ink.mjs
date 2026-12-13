// 扫描件转成文字后，文字是不是还落在扫描图原来的位置（墨迹对齐）
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-text-ink');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, path.resolve('test-pdfs/scanned.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-run-ocr', { timeout: 240000 });
await page.waitForTimeout(1500);
const out = await page.evaluate(async () => {
  const host = document.querySelector('.pdf-page');
  const hostRect = host.getBoundingClientRect();
  const metas = await window.margin.articles.list();
  let payload = null;
  for (const meta of metas) {
    payload = await window.margin.pdfData(meta.id);
    if (payload) break;
  }
  if (!payload) return { error: '拿不到 PDF 文件' };
  const doc = await window.__marginPdf.openPdf(payload.data);
  const pdfPage = await doc.getPage(1);
  const base = pdfPage.getViewport({ scale: 1 });
  const scale = hostRect.width / base.width;
  const viewport = pdfPage.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await pdfPage.render({ canvasContext: ctx, viewport }).promise;
  const ink = (left, top, width, height) => {
    const x = Math.max(0, Math.round(left));
    const y = Math.max(0, Math.round(top));
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (x + w > canvas.width || y + h > canvas.height) return null;
    const data = ctx.getImageData(x, y, w, h).data;
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11 < 150) dark += 1;
    }
    return dark / (w * h);
  };
  let inSum = 0;
  let downSum = 0;
  let counted = 0;
  for (const el of [...host.querySelectorAll('.pdf-run-ocr')].slice(0, 60)) {
    const r = el.getBoundingClientRect();
    const left = r.left - hostRect.left;
    const top = r.top - hostRect.top;
    const a = ink(left, top, r.width, r.height);
    const b = ink(left, top + r.height * 0.7, r.width, r.height);
    if (a == null || b == null) continue;
    inSum += a;
    downSum += b;
    counted += 1;
  }
  return { counted, inBox: +(inSum / counted).toFixed(3), shiftedDown: +(downSum / counted).toFixed(3) };
});
console.log(JSON.stringify(out));
await app.close();

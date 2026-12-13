// 真凭据：把同一页渲染成位图，逐块量「文字块里有多少墨」vs「下移半行的对照框」
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('runs-ink');
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(PROFILE, 'data'), { recursive: true });
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
await page.locator('.card', { hasText: '2024' }).first().click();
await page.waitForTimeout(4500);
await page.evaluate(() => [...document.querySelectorAll('.pdf-page')][1]?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(3500);
const result = await page.evaluate(async () => {
  const metas = await window.margin.articles.list();
  const meta = metas.find((m) => m.title.includes('2024'));
  const payload = await window.margin.pdfData(meta.id);
  const api = window.__marginPdf;
  const doc = await api.openPdf(payload.data);
  const host = [...document.querySelectorAll('.pdf-page')][1];
  const hostRect = host.getBoundingClientRect();
  const pdfPage = await doc.getPage(2);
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
  let rightSum = 0;
  let counted = 0;
  for (const el of [...host.querySelectorAll('.pdf-run')].slice(0, 50)) {
    const r = el.getBoundingClientRect();
    const left = r.left - hostRect.left;
    const top = r.top - hostRect.top;
    const a = ink(left, top, r.width, r.height);
    const b = ink(left, top + r.height * 0.6, r.width, r.height);
    const c = ink(left + r.width * 0.7, top, r.width, r.height);
    if (a == null || b == null || c == null) continue;
    inSum += a;
    downSum += b;
    rightSum += c;
    counted += 1;
  }
  return { counted, inBox: +(inSum / counted).toFixed(3), shiftedDown: +(downSum / counted).toFixed(3), shiftedRight: +(rightSum / counted).toFixed(3) };
});
console.log(JSON.stringify(result));
await app.close();

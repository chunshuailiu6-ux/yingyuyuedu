// 选区框和原图上的字到底贴不贴：在画布像素里看框内/框外的墨量
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const source = path.join(process.env.APPDATA, 'Margin', 'data', 'pdfs', 'c73c5e67-9378-4484-870d-fe180bf2a637.pdf');
const copy = path.join(os.tmpdir(), 'exam-band.pdf');
fs.copyFileSync(source, copy);
const PROFILE = prepareProfile('pdf-band-fit');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({
    title: imported.name.replace(/\.pdf$/i, ''),
    paragraphs: imported.paragraphs,
    source: imported.name,
    pages: imported.pages,
    kind: imported.kind,
    pdfFile: imported.pdfFile,
  });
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

// 选一个词
await page.evaluate(() => {
  const runs = [...document.querySelectorAll('.pdf-page[data-page="1"] .pdf-run')];
  for (const run of runs) {
    const node = run.firstChild;
    if (!node || node.nodeType !== 3) continue;
    const match = /[A-Za-z]{5,}/.exec(node.textContent || '');
    if (!match) continue;
    const range = document.createRange();
    range.setStart(node, match.index);
    range.setEnd(node, match.index + match[0].length);
    if (range.getBoundingClientRect().top < 200) continue;
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    run.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    document.dispatchEvent(new Event('selectionchange'));
    return;
  }
});
await page.waitForTimeout(600);

const fit = await page.evaluate(() => {
  const band = document.querySelector('.pdf-sel-layer .pdf-sel');
  const pageEl = document.querySelector('.pdf-page[data-page="1"]');
  const canvas = pageEl.querySelector('canvas');
  if (!band || !canvas) return null;
  const bandRect = band.getBoundingClientRect();
  const pageRect = pageEl.getBoundingClientRect();
  const dpr = canvas.width / pageRect.width;
  const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  const inkIn = (left, right, top, bottom) => {
    let ink = 0;
    let total = 0;
    for (let y = Math.max(0, Math.round(top * dpr)); y < Math.min(canvas.height, Math.round(bottom * dpr)); y += 2) {
      for (let x = Math.max(0, Math.round(left * dpr)); x < Math.min(canvas.width, Math.round(right * dpr)); x += 2) {
        const offset = (y * canvas.width + x) * 4;
        total += 1;
        if (data[offset] < 190) ink += 1;
      }
    }
    return total ? ink / total : 0;
  };
  const local = {
    left: bandRect.left - pageRect.left,
    right: bandRect.right - pageRect.left,
    top: bandRect.top - pageRect.top,
    bottom: bandRect.bottom - pageRect.top,
  };
  const height = local.bottom - local.top;
  // 逐列墨量：看框的左右边是不是落在字的起止处
  const columns = [];
  const y0 = Math.max(0, Math.round(local.top * dpr));
  const y1 = Math.min(canvas.height, Math.round(local.bottom * dpr));
  const x0 = Math.max(0, Math.round((local.left - 30) * dpr));
  const x1 = Math.min(canvas.width, Math.round((local.right + 40) * dpr));
  for (let x = x0; x < x1; x += 1) {
    let ink = 0;
    for (let y = y0; y < y1; y += 1) {
      const offset = (y * canvas.width + x) * 4;
      if (data[offset] < 190) ink += 1;
    }
    columns.push(ink);
  }
  const inked = columns.map((value, index) => (value > 0 ? index : -1)).filter((index) => index >= 0);
  const firstInkX = inked.length ? x0 / dpr + inked[0] : null;
  const lastInkX = inked.length ? x0 / dpr + inked[inked.length - 1] : null;
  return {
    band: { left: Math.round(local.left), width: Math.round(local.right - local.left), height: Math.round(height) },
    inkInside: Number(inkIn(local.left, local.right, local.top, local.bottom).toFixed(3)),
    inkLeftOf: Number(inkIn(local.left - 24, local.left, local.top, local.bottom).toFixed(3)),
    inkRightOf: Number(inkIn(local.right, local.right + 24, local.top, local.bottom).toFixed(3)),
    inkAbove: Number(inkIn(local.left, local.right, local.top - 12, local.top).toFixed(3)),
    firstInkX: firstInkX === null ? null : Math.round(firstInkX - local.left),
    lastInkX: lastInkX === null ? null : Math.round(lastInkX - local.left),
  };
});
console.log('框与字:', JSON.stringify(fit));
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.sel-toolbar button, .toolbar button')].find((b) => (b.title || b.textContent || '').includes('高亮'));
  btn?.click();
});
await page.waitForTimeout(900);
const hlInfo = await page.evaluate(() => {
  const hl = document.querySelector('.pdf-hl-layer .pdf-hl');
  if (!hl) return null;
  const r = hl.getBoundingClientRect();
  const s = getComputedStyle(hl);
  return { rect: [Math.round(r.width), Math.round(r.height)], background: s.backgroundColor, shadow: s.boxShadow.slice(0, 40), z: s.zIndex };
});
console.log('高亮层:', JSON.stringify(hlInfo));
await page.locator('.pdf-page[data-page="1"]').screenshot({ path: 'shots/107-page-with-hl.png', timeout: 60000 });
await page.screenshot({ path: 'shots/106-band-fit.png', timeout: 60000 });
await app.close();

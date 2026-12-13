// 真试卷：扫描页不画扫描图，文字按原坐标摆回去（排版照旧）
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const source = path.join(process.env.APPDATA, 'Margin', 'data', 'pdfs', 'c73c5e67-9378-4484-870d-fe180bf2a637.pdf');
const copy = path.join(os.tmpdir(), 'exam-keep-format.pdf');
fs.copyFileSync(source, copy);
const PROFILE = prepareProfile('exam-keep-format');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 160)));
await page.waitForSelector('.rail', { timeout: 25000 });
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: imported.name.replace(/\.pdf$/i, ''), paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
}, copy);
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
await page.locator('.card').first().click();
await page.waitForSelector('.pdf-run', { timeout: 120000 });
await page.waitForTimeout(2500);
const info = await page.evaluate(async () => {
  const pages = [...document.querySelectorAll('.pdf-page')];
  const first = pages[0];
  const runs = [...(first?.querySelectorAll('.pdf-run') || [])];
  const canvas = first?.querySelector('canvas');
  const boxes = runs.slice(0, 6).map((el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      text: el.textContent.slice(0, 18),
      fontSize: style.fontSize,
      color: style.color,
      left: Math.round(rect.left - first.getBoundingClientRect().left),
      top: Math.round(rect.top - first.getBoundingClientRect().top),
      width: Math.round(rect.width),
    };
  });
  return {
    kind: (await window.margin.articles.list())[0].kind,
    pages: pages.length,
    canvases: document.querySelectorAll('.pdf-scroll canvas').length,
    firstPageCanvas: Boolean(canvas),
    runs: runs.length,
    boxes,
    convertBar: document.querySelectorAll('.pdf-convert').length,
    sub: document.querySelector('.reader-sub')?.textContent?.trim(),
  };
});
console.log(JSON.stringify({ kind: info.kind, pages: info.pages, canvases: info.canvases, runs: info.runs, convertBar: info.convertBar, sub: info.sub, boxes: info.boxes.slice(0, 3) }));
await page.screenshot({ path: 'shots/90-exam-text-keep-format.png', timeout: 60000 });
await app.close();

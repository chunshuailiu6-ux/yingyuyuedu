// 转换后的试卷正文排版是否正常 + 文字版 PDF 是否保持原样
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const source = path.join(process.env.APPDATA, 'Margin', 'data', 'pdfs', 'c73c5e67-9378-4484-870d-fe180bf2a637.pdf');
const copy = path.join(os.tmpdir(), 'exam-2024-real.pdf');
fs.copyFileSync(source, copy);
const PROFILE = prepareProfile('exam-body-review');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
const id = await page.evaluate(async ([exam, text]) => {
  const [a] = await window.margin.readDropped([exam]);
  const first = await window.margin.articles.create({ title: a.title, paragraphs: a.paragraphs, source: a.name, pages: a.pages, kind: a.kind, pdfFile: a.pdfFile });
  const [b] = await window.margin.readDropped([text]);
  await window.margin.articles.create({ title: b.title, paragraphs: b.paragraphs, source: b.name, pages: b.pages, kind: b.kind, pdfFile: b.pdfFile });
  return first.id;
}, [copy, path.resolve('test-pdfs/print-article.pdf')]);
await page.reload();
await page.waitForSelector('.card', { timeout: 25000 });
// 第二张卡是文字版 PDF（按时间倒序，先导入的是第二张）
const cards = page.locator('.card');
console.log('卡片数', await cards.count());
await cards.nth(1).click();
await page.waitForSelector('.para', { timeout: 180000 });
await page.waitForTimeout(800);
const examInfo = await page.evaluate(async (articleId) => {
  const full = await window.margin.articles.get(articleId);
  const paras = [...document.querySelectorAll('.para')];
  const style = paras[0] ? getComputedStyle(paras[0]) : null;
  return {
    kind: full.kind, paras: full.paragraphs.length, title: full.title, pages: full.pages,
    fontSize: style?.fontSize, lineHeight: style?.lineHeight, textAlign: style?.textAlign,
    pdfPages: document.querySelectorAll('.pdf-page').length,
    canvases: document.querySelectorAll('canvas').length,
    sub: document.querySelector('.reader-sub')?.textContent?.trim(),
    sample: full.paragraphs.slice(0, 6),
  };
}, id);
console.log(JSON.stringify(examInfo, null, 1).slice(0, 1200));
await page.screenshot({ path: 'shots/88-exam-body-text.png', timeout: 60000 });
await app.close();

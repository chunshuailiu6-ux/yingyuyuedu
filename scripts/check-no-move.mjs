// 文本文章 + PDF：开面板前后滚动位置与宽度都不变
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('no-move');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (p) => {
  const [pdf] = await window.margin.readDropped([p]);
  await window.margin.articles.create({ title: pdf.title, paragraphs: pdf.paragraphs, source: pdf.name, pages: pdf.pages, kind: pdf.kind, pdfFile: pdf.pdfFile });
  const [txt] = await window.margin.readDropped([p.replace('print-article.pdf', 'bilingual.pdf')]);
  await window.margin.articles.create({ title: txt.title, paragraphs: txt.paragraphs, source: txt.name });
}, path.resolve('test-pdfs/print-article.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1500, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });

const readState = () => page.evaluate(() => {
  const scroll = document.querySelector('.reader-scroll');
  const head = document.querySelector('.reader-title')?.textContent?.slice(0, 16);
  return {
    head,
    scrollTop: Math.round(scroll.scrollTop),
    scrollHeight: Math.round(scroll.scrollHeight),
    clientWidth: Math.round(scroll.clientWidth),
    panel: Boolean(document.querySelector('.inspector')),
  };
});

for (const idx of [0, 1]) {
  await page.locator('.card').nth(idx).click();
  await page.waitForTimeout(2600);
  // 先把整篇预载完，再定位，排除懒加载造成的假移动
  await page.evaluate(() => { const el = document.querySelector('.reader-scroll'); el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(1800);
  await page.evaluate(() => { const el = document.querySelector('.reader-scroll'); el.scrollTop = Math.round(el.scrollHeight * 0.35); });
  await page.waitForTimeout(1500);
  const before = await readState();
  await page.locator('.icon-btn[title="翻译 / 收藏 / 笔记面板"]').click();
  await page.waitForTimeout(900);
  const after = await readState();
  console.log(`第${idx + 1}篇`, JSON.stringify(before), '→', JSON.stringify(after));
  await page.locator('.insp-head .icon-btn').last().click();
  await page.waitForTimeout(500);
  const closed = await readState();
  console.log('  关面板后', JSON.stringify(closed));
  await page.locator('.icon-btn[title="返回书架"]').click();
  await page.waitForTimeout(800);
}
await app.close();

// 面板浮上来后，阅读页右上角的按钮会不会被盖住
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('panel-overlay');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({
    title: imported.title, paragraphs: imported.paragraphs, source: imported.name,
    pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile,
  });
  const [text] = await window.margin.readDropped([p.replace('print-article.pdf', 'bilingual.pdf')]);
}, path.resolve('test-pdfs/print-article.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1400, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2600);

// 打开面板
await page.locator('.icon-btn[title="翻译 / 收藏 / 笔记面板"]').click();
await page.waitForTimeout(700);
const geom = await page.evaluate(() => {
  const panel = document.querySelector('.inspector');
  const pr = panel?.getBoundingClientRect();
  const buttons = [...document.querySelectorAll('.reader-head .icon-btn, .pdf-head .icon-btn, .reader-actions .icon-btn')].map((el) => {
    const r = el.getBoundingClientRect();
    const covered = pr ? r.right > pr.left && r.left < pr.right && r.bottom > pr.top && r.top < pr.bottom : false;
    return { title: el.getAttribute('title'), left: Math.round(r.left), covered };
  });
  return { panel: pr ? { left: Math.round(pr.left), width: Math.round(pr.width), height: Math.round(pr.height) } : null, buttons };
});
console.log(JSON.stringify(geom, null, 0));
await page.screenshot({ path: 'shots/77-panel-overlay.png', timeout: 30000 });
await app.close();

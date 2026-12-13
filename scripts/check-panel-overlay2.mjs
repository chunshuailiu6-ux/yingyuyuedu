import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('panel-overlay2');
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
}, path.resolve('test-pdfs/print-article.pdf'));
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize(); win.setSize(1400, 1000); win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2600);
await page.locator('.icon-btn[title="翻译 / 收藏 / 笔记面板"]').click();
await page.waitForTimeout(500);
const geom = await page.evaluate(() => {
  const panel = document.querySelector('.inspector')?.getBoundingClientRect();
  const all = [...document.querySelectorAll('.icon-btn')].map((el) => {
    const r = el.getBoundingClientRect();
    const covered = panel ? r.right > panel.left && r.bottom > panel.top && r.top < panel.bottom : false;
    return { title: el.getAttribute('title'), right: Math.round(r.right), top: Math.round(r.top), covered };
  });
  return { panelLeft: panel ? Math.round(panel.left) : null, buttons: all.filter((b) => b.top < 120) };
});
console.log(JSON.stringify(geom));
await app.close();

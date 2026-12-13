import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-dom-check');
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
}, path.resolve('test-pdfs/two-column.pdf'));
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2500);
const info = await page.evaluate(() => {
  const layer = document.querySelector('.pdf-lines');
  const kids = [...layer.childNodes].slice(0, 6).map((n) => `${n.nodeType}:${JSON.stringify((n.textContent || '').slice(0, 12))}`);
  return {
    childNodes: layer.childNodes.length,
    kids,
    textStart: JSON.stringify(layer.textContent.slice(0, 80)),
  };
});
console.log(JSON.stringify(info, null, 0));
await app.close();

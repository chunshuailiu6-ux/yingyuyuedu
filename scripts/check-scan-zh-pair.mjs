// 转成正文后：每句英文下面有没有跟着灰色中文（双语扫描件）
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-zh-pair');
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
await page.waitForSelector('.para', { timeout: 240000 });
await page.waitForTimeout(1500);
const info = await page.evaluate(() => {
  const paras = [...document.querySelectorAll('.para')].map((el) => {
    const en = [...el.querySelectorAll('.sent')].map((s) => s.textContent.trim());
    const zh = [...el.querySelectorAll('.sent-zh')].map((s) => s.textContent.trim());
    return { en: en.slice(0, 2), zh: zh.slice(0, 2) };
  });
  const metas = null;
  return { paras: paras.length, first: paras.slice(0, 4), zhCount: document.querySelectorAll('.sent-zh').length, sentCount: document.querySelectorAll('.sent').length };
});
console.log(JSON.stringify(info).slice(0, 1200));
// 存一份，看看持久化后的段落/译文
const saved = await page.evaluate(async () => {
  const list = await window.margin.articles.list();
  const meta = list[list.length - 1];
  const full = await window.margin.articles.get(meta.id);
  return { kind: full.kind, paras: full.paragraphs.length, zh: (full.translations || []).filter(Boolean).length, pages: full.pages };
});
console.log('存盘', JSON.stringify(saved));
await page.screenshot({ path: 'shots/86-scan-body.png', timeout: 60000 });
await app.close();

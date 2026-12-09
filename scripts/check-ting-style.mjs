// 对照每日英语听力，检查正文关键样式是否真的生效。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('style-check');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.evaluate(async (txt) => {
  const files = await window.margin.readDropped([txt]);
  for (const file of files) {
    const paragraphs = file.paragraphs || String(file.text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    await window.margin.articles.create({ title: paragraphs[0].slice(0, 40), paragraphs, source: 'probe' });
  }
}, path.resolve('test-pdfs/long-article.txt'));

const open = async () => {
  await page.reload();
  await page.waitForSelector('.card', { timeout: 20000 });
  await page.locator('.card').first().click();
  await page.waitForTimeout(2800);
};

const style = () =>
  page.evaluate(() => {
    const sent = document.querySelector('.article-body .sent');
    const zh = document.querySelector('.article-body .sent-zh');
    const pair = document.querySelector('.article-body .pair');
    const head = document.querySelector('.article-head');
    const cs = getComputedStyle(sent);
    const zs = zh ? getComputedStyle(zh) : null;
    const ps = pair ? getComputedStyle(pair) : null;
    return {
      paged: document.querySelector('.reader-scroll').classList.contains('is-paged'),
      en: { size: cs.fontSize, lh: cs.lineHeight, align: cs.textAlign, hyphens: cs.hyphens, lang: sent.lang },
      zh: zs ? { size: zs.fontSize, lh: zs.lineHeight, color: zs.color, border: zs.borderLeftWidth, pad: zs.paddingLeft, marginTop: zs.marginTop } : null,
      pairGap: ps ? ps.marginBottom : null,
      head: head ? getComputedStyle(head).display : 'missing',
      contentTop: Math.round(document.querySelector('.article-body .sent').getBoundingClientRect().top - document.querySelector('.reader-scroll').getBoundingClientRect().top),
      hyphenated: [...document.querySelectorAll('.article-body .sent')].filter((el) => /[\u00ad\u2010-]$/.test(el.innerText.trim())).length,
    };
  });

await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1920, 1080);
  win.center();
});
await page.waitForTimeout(500);
await open();
console.log('1920 两栏:', JSON.stringify(await style()));

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1000, 800));
await page.waitForTimeout(600);
await open();
console.log('1000 单栏:', JSON.stringify(await style()));
await app.close();

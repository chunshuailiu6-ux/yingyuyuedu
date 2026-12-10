// UI 流程验证：先高亮一个单词，再把整句高亮，两层都要在。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('hl-ui');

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

await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1440, 900);
  win.center();
});
await page.waitForTimeout(400);
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForSelector('.reader-scroll', { timeout: 20000 });
await page.waitForTimeout(2400);

const selectWord = (index) =>
  page.evaluate((n) => {
    const p = document.querySelector('p.sent[data-pi="0"]');
    const full = (p.textContent || '').trim();
    const words = full.split(/\s+/);
    const word = words[n] || words[0];
    const at = full.indexOf(word);
    if (at < 0) return false;
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let node;
    let consumed = 0;
    let target = null;
    while ((node = walker.nextNode())) {
      const len = (node.textContent || '').length;
      if (at >= consumed && at < consumed + len) {
        target = { node, start: at - consumed };
        break;
      }
      consumed += len;
    }
    if (!target) return false;
    const range = document.createRange();
    range.setStart(target.node, target.start);
    range.setEnd(target.node, Math.min(target.start + word.length, (target.node.textContent || '').length));
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return word;
  }, index);

const selectSentence = () =>
  page.evaluate(() => {
    const p = document.querySelector('p.sent[data-pi="0"]');
    const range = document.createRange();
    range.selectNodeContents(p);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return (range.toString() || '').slice(0, 24);
  });

const marks = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('p.sent[data-pi="0"] mark')].map(
      (m) => `${m.className.includes('is-inner') ? 'inner' : 'outer'}:${m.textContent.slice(0, 16)}`
    )
  );

console.log('选中单词:', await selectWord(2));
await page.waitForSelector('.toolbar .swatch', { timeout: 8000 });
await page.locator('.swatch[data-color="sage"]').click();
await page.waitForTimeout(700);
console.log('第一层:', JSON.stringify(await marks()));

console.log('选中整句:', await selectSentence());
await page.waitForSelector('.toolbar .swatch', { timeout: 8000 });
await page.locator('.swatch[data-color="ochre"]').click();
await page.waitForTimeout(800);
console.log('叠加后:', JSON.stringify(await marks()));

await page.locator('mark.hl.is-inner').first().click();
await page.waitForTimeout(500);
console.log(
  '点内层:',
  JSON.stringify(
    await page.evaluate(() => {
      const pop = document.querySelector('.hl-pop');
      return pop ? { quote: pop.querySelector('.hl-pop-quote')?.textContent } : null;
    })
  )
);

await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForSelector('.reader-scroll', { timeout: 20000 });
await page.waitForTimeout(1800);
console.log('重载后:', JSON.stringify(await marks()));

await page.screenshot({ path: 'shots/63-nested-highlight.png', timeout: 30000 });
await app.close();

// 句子高亮 + 单词高亮叠加：两层都要保留，点击短的（单词）优先。
import { _electron as electron } from 'playwright-core';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('nested-hl');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);

const article = await page.evaluate(async () => {
  const paragraphs = [
    'Two columns let a wide window hold more text without stretching every line too far.',
    'The reader keeps one sentence per row, with the Chinese translation directly underneath it.',
    'What makes a reader return to the same page is not the layout but the sentences it keeps for them.',
  ];
  const created = await window.margin.articles.create({ title: '叠加高亮', paragraphs, source: 'probe' });
  // 先高亮单词（短），再高亮整个句子（长），用来验证两者都不丢
  const first = paragraphs[0];
  const word = 'columns';
  const at = first.indexOf(word);
  const highlights = [
    { id: 'hl-word', pi: 0, start: at, end: at + word.length, color: 'sage', text: word, note: '这一处说的是栏', createdAt: 1 },
    { id: 'hl-sent', pi: 0, start: 0, end: first.length, color: 'ochre', text: first, note: '整句高亮', createdAt: 2 },
  ];
  await window.margin.articles.update(created.id, { highlights });
  return { id: created.id, len: first.length };
});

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
await page.waitForTimeout(1800);

const dom = await page.evaluate(() => {
  const sent = document.querySelector('p.sent[data-pi="0"]');
  const marks = [...document.querySelectorAll('p.sent[data-pi="0"] mark')].map((m) => ({
    hid: m.dataset.hid,
    cls: m.className,
    text: m.textContent.slice(0, 24),
    depth: (() => {
      let d = 0;
      let p = m.parentElement;
      while (p) {
        if (p.tagName === 'MARK') d += 1;
        p = p.parentElement;
      }
      return d;
    })(),
    bg: getComputedStyle(m).backgroundColor,
  }));
  return { marks, sentText: sent?.textContent.slice(0, 40) };
});
console.log('DOM:', JSON.stringify(dom, null, 0));

// 点单词：应该弹单词那条高亮（有笔记）
await page.locator('mark[data-hid="hl-word"]').first().click();
await page.waitForTimeout(500);
const wordPop = await page.evaluate(() => {
  const pop = document.querySelector('.hl-pop');
  if (!pop) return null;
  return {
    quote: pop.querySelector('.hl-pop-quote')?.textContent,
    note: pop.querySelector('.note-input')?.value,
  };
});
console.log('点单词:', JSON.stringify(wordPop));

// 点句子里非单词部分：应该弹整句那条
await page.evaluate(() => {
  const mark = document.querySelector('mark[data-hid="hl-sent"]');
  const rect = mark.getBoundingClientRect();
  const ev = (type) => new MouseEvent(type, { bubbles: true, clientX: rect.right - 6, clientY: rect.top + rect.height / 2 });
  mark.dispatchEvent(ev('mousedown'));
  mark.dispatchEvent(ev('click'));
});
await page.waitForTimeout(500);
const sentPop = await page.evaluate(() => {
  const pop = document.querySelector('.hl-pop');
  if (!pop) return null;
  return {
    quote: pop.querySelector('.hl-pop-quote')?.textContent?.slice(0, 30),
    note: pop.querySelector('.note-input')?.value,
  };
});
console.log('点句子:', JSON.stringify(sentPop));

const style = await page.evaluate(() => {
  const inner = document.querySelector('mark[data-hid="hl-word"]');
  const outer = document.querySelector('mark[data-hid="hl-sent"]');
  return {
    innerShadow: getComputedStyle(inner).boxShadow,
    innerBg: getComputedStyle(inner).backgroundColor,
    outerBg: getComputedStyle(outer).backgroundColor,
  };
});
console.log('层样式:', JSON.stringify(style));

// 交叉范围（0-10 与 5-20）也不能互相吞掉
await page.evaluate(async () => {
  const p = 'The reader keeps one sentence per row, with the Chinese translation directly underneath it.';
  const list = await window.margin.articles.list();
  const target = list.find((a) => a.title === '叠加高亮');
  await window.margin.articles.update(target.id, {
    highlights: [
      { id: 'x-a', pi: 1, start: 0, end: 26, color: 'sky', text: p.slice(0, 26), createdAt: 1 },
      { id: 'x-b', pi: 1, start: 10, end: 46, color: 'rose', text: p.slice(10, 46), note: '交叉的一段', createdAt: 2 },
    ],
  });
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForSelector('.reader-scroll', { timeout: 20000 });
await page.waitForTimeout(1500);
const crossing = await page.evaluate(() => {
  const marks = [...document.querySelectorAll('p.sent[data-pi="1"] mark')].map((m) => `${m.dataset.hid}:${m.className.includes('is-inner') ? 'inner' : 'outer'}:${m.textContent.slice(0, 8)}`);
  return marks;
});
console.log('交叉高亮:', JSON.stringify(crossing));

await page.screenshot({ path: 'shots/63-nested-highlight.png', timeout: 30000 });
await app.close();

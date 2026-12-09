// 多窗口尺寸扫一遍两栏翻页：每页是否对齐、最后一页是否有内容被切、滚轮是否一次一页。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('paged-sweep');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(800);
await page.evaluate(async (txt) => {
  const files = await window.margin.readDropped([txt]);
  for (const file of files) {
    const paragraphs = file.paragraphs || String(file.text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    await window.margin.articles.create({ title: paragraphs[0].slice(0, 40), paragraphs, source: 'probe' });
  }
}, path.resolve('test-pdfs/long-article.txt'));

const sizes = [
  [1366, 768],
  [1440, 900],
  [1680, 1050],
  [1920, 1080],
  [2560, 1440],
];

for (const [w, h] of sizes) {
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size[0], size[1]), [w, h]);
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForSelector('.card', { timeout: 20000 });
  await page.locator('.card').first().click();
  await page.waitForTimeout(2600);

  const probe = async () =>
    page.evaluate(() => {
      const scroller = document.querySelector('.reader-scroll');
      const article = document.querySelector('.article');
      const cs = getComputedStyle(article);
      const padL = parseFloat(cs.paddingLeft);
      const padR = parseFloat(cs.paddingRight);
      const view = scroller.getBoundingClientRect();
      const visibleLeft = view.left + padL;
      const visibleRight = view.left + scroller.clientWidth - padR;
      const bad = [];
      for (const el of document.querySelectorAll('.article-body p.sent, .article-body p.sent-zh, .article-end')) {
        const b = el.getBoundingClientRect();
        if (!b.width && !b.height) continue;
        if (b.right <= visibleLeft || b.left >= visibleRight) continue;
        if (b.left < visibleLeft - 1 || b.right > visibleRight + 1) bad.push(el.textContent.slice(0, 14));
      }
      return {
        label: [...document.querySelectorAll('.reader-sub span')].map((s) => s.textContent).join(' '),
        transform: cs.transform,
        clipped: bad.length,
        sample: bad.slice(0, 2),
      };
    });

  const pages = (await probe()).label.match(/第 (\d+) \/ (\d+) 页/);
  const total = pages ? Number(pages[2]) : 0;
  const seen = new Set();
  for (let i = 0; i < total; i += 1) {
    await page.mouse.move(Math.round(w / 2), Math.round(h / 2));
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(330);
    const s = await probe();
    seen.add(s.label);
    if (s.clipped) console.log(`  ${w}x${h} 第 ${i + 1} 屏有 ${s.clipped} 处贴边:`, JSON.stringify(s.sample));
  }
  const last = await probe();
  console.log(
    `${w}x${h}: 页数 ${total} | 翻到 ${last.label.replace(/^.*?(第)/, '$1')} | 末页贴边 ${last.clipped} | 每屏都不同 ${seen.size === total}`
  );
}

await app.close();

import { _electron as electron } from 'playwright-core';

delete process.env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ['.'], cwd: process.cwd() });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('console', m.text()));
await page.waitForSelector('.rail');
await page.waitForTimeout(1200);

const lum = (rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const parse = (str) => (str.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);
const ratio = (fg, bg) => {
  const a = lum(parse(fg));
  const b = lum(parse(bg));
  return +(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2));
};

await page.locator('.card').first().click();
await page.waitForSelector('.article-body p');
await page.waitForTimeout(1200);

const read = () =>
  page.evaluate(() => {
    const cs = (sel, prop) => {
      const el = document.querySelector(sel);
      return el ? getComputedStyle(el).getPropertyValue(prop) : null;
    };
    const rect = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const clipped = [];
    document.querySelectorAll('.article-body p, .card-title, .aside-continue-title').forEach((el) => {
      if (el.scrollHeight > el.clientHeight + 2 && getComputedStyle(el).overflow !== 'visible') {
        clipped.push(el.className);
      }
    });
    return {
      theme: document.documentElement.dataset.theme,
      paperBg: cs('.stage', 'background-color'),
      inkColor: cs('.article-body p', 'color'),
      bodyRect: rect('.article-body'),
      bodyFont: cs('.article-body', 'font-size'),
      lineHeight: cs('.article-body', 'line-height'),
      topBar: rect('.reader-top'),
      title: rect('.article-title'),
      kickerColor: cs('.article-kicker', 'color'),
      mutedColor: cs('.article-meta', 'color'),
      paraCount: document.querySelectorAll('.article-body p').length,
      clipped,
      charsPerLine: (() => {
        const p = document.querySelector('.article-body p');
        const range = document.createRange();
        range.selectNodeContents(p);
        const rects = Array.from(range.getClientRects());
        if (!rects.length) return 0;
        const firstTop = Math.round(rects[0].top);
        const firstLine = rects.filter((r) => Math.round(r.top) === firstTop);
        return firstLine.length ? firstLine[firstLine.length - 1].right - firstLine[0].left : 0;
      })(),
    };
  });

const paper = await read();
console.log('PAPER', JSON.stringify(paper));
console.log('contrast body/bg:', ratio(paper.inkColor, paper.paperBg));
console.log('contrast kicker/bg:', ratio(paper.kickerColor, paper.paperBg));

await page.evaluate(() => {
  document.documentElement.dataset.theme = 'night';
});
await page.waitForTimeout(400);
const night = await read();
console.log('NIGHT', JSON.stringify({ ...night, clipped: night.clipped.length }));
console.log('night contrast body/bg:', ratio(night.inkColor, night.paperBg));
console.log('night contrast kicker/bg:', ratio(night.kickerColor, night.paperBg));
await page.screenshot({ path: 'shots/qa-night-reader.png', animations: 'disabled' });

await app.close();

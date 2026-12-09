import { _electron as electron } from 'playwright-core';

delete process.env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);

const measure = async (label) => {
  const data = await page.evaluate(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {
        w: Math.round(r.width),
        h: Math.round(r.height),
        overflowX: el.scrollWidth - el.clientWidth,
        overflowY: el.scrollHeight - el.clientHeight,
      };
    };
    const clipped = [];
    document.querySelectorAll('.kicker, h1, .stat-label, .card-index, .nav-label, .brand-text, .aside-kicker, .set-label, .chip, .btn, .titlebar-label b').forEach((el) => {
      if (el.scrollWidth > el.clientWidth + 1) clipped.push(`${el.className}: ${el.textContent?.trim().slice(0, 18)} (${el.scrollWidth}>${el.clientWidth})`);
    });
    return {
      brand: box('.brand-text'),
      h1: box('.page-head h1'),
      kicker: box('.kicker'),
      stats: box('.lib-stats'),
      card: box('.card'),
      clipped,
    };
  });
  console.log(label, JSON.stringify(data));
};

await measure('library');
for (const name of ['收藏', '笔记', '设置']) {
  await page.locator(`.rail button:has-text("${name}")`).first().click();
  await page.waitForTimeout(500);
  await measure(name);
}
await app.close();

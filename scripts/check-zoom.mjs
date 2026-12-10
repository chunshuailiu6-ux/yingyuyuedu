// Ctrl + 滚轮 / Ctrl + +-0 缩放字号；顺带看是否影响分页与滚动。
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('zoom');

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
  win.setSize(1920, 1080);
  win.center();
});
await page.waitForTimeout(500);
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForSelector('.reader-scroll', { timeout: 20000 });
await page.waitForTimeout(2600);

const state = () =>
  page.evaluate(() => {
    const art = document.querySelector('.article');
    const sent = document.querySelector('.article-body .sent');
    const scroller = document.querySelector('.reader-scroll');
    return {
      fontSize: sent ? getComputedStyle(sent).fontSize : null,
      columns: getComputedStyle(art).columnCount,
      paged: scroller.classList.contains('is-paged'),
      zoom: Number((window.margin.settings.get ? '' : '') || 0) || null,
    };
  });

const size = async () =>
  page.evaluate(async () => {
    const s = await window.margin.settings.get();
    return s.fontSize;
  });

console.log('初始:', JSON.stringify(await state()), 'settings.fontSize =', await size());

await page.mouse.move(960, 600);
for (let i = 0; i < 3; i++) {
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -120);
  await page.keyboard.up('Control');
  await page.waitForTimeout(160);
}
await page.waitForTimeout(400);
console.log('Ctrl+上滚 3 次:', JSON.stringify(await state()), 'settings.fontSize =', await size());

for (let i = 0; i < 2; i++) {
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 120);
  await page.keyboard.up('Control');
  await page.waitForTimeout(160);
}
await page.waitForTimeout(400);
console.log('Ctrl+下滚 2 次:', JSON.stringify(await state()), 'settings.fontSize =', await size());

// 普通滚轮不应该改字号，只滚动
await page.mouse.wheel(0, 300);
await page.waitForTimeout(400);
const afterPlain = await page.evaluate(() => {
  const s = document.querySelector('.reader-scroll');
  return { scrollTop: Math.round(s.scrollTop), fontSize: getComputedStyle(document.querySelector('.article-body .sent')).fontSize };
});
console.log('普通滚轮:', JSON.stringify(afterPlain), 'settings.fontSize =', await size());

await page.keyboard.down('Control');
await page.keyboard.press('0');
await page.keyboard.up('Control');
await page.waitForTimeout(400);
console.log('Ctrl+0:', JSON.stringify(await state()), 'settings.fontSize =', await size());

// 两栏模式下也生效，且仍保持两栏
await page.evaluate(async () => {
  await window.margin.settings.set({ layout: 'paged' });
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2400);
await page.mouse.move(960, 600);
for (let i = 0; i < 4; i++) {
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -120);
  await page.keyboard.up('Control');
  await page.waitForTimeout(160);
}
await page.waitForTimeout(600);
console.log('两栏 Ctrl+滚轮 放大 4 次:', JSON.stringify(await state()), 'settings.fontSize =', await size());
await page.screenshot({ path: 'shots/62-ctrl-zoom-paged.png', timeout: 30000 });

await page.evaluate(async () => {
  await window.margin.settings.set({ layout: 'scroll', fontSize: 17 });
});
await app.close();

// 装好的版本上：拖选不出双影、单词高亮只亮这个词、查词/开面板照常
import { _electron as electron } from 'playwright-core';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const app = await electron.launch({ executablePath: exe, timeout: 90000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.card', { timeout: 30000 });
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1500, 1000);
  win.center();
});
await page.locator('.card', { hasText: '2024年考研' }).first().click();
await page.waitForSelector('.pdf-run', { timeout: 120000 });
await page.evaluate(() => {
  document.querySelector('.pdf-page[data-page="1"]')?.scrollIntoView({ block: 'start' });
});
await page.waitForTimeout(2200);

// 真实拖选一个词
const word = await page.evaluate(() => {
  const runs = [...document.querySelectorAll('.pdf-page[data-page="1"] .pdf-run')];
  for (const run of runs) {
    const node = run.firstChild;
    if (!node || node.nodeType !== 3) continue;
    const match = /[A-Za-z]{5,}/.exec(node.textContent || '');
    if (!match) continue;
    const range = document.createRange();
    range.setStart(node, match.index);
    range.setEnd(node, match.index + match[0].length);
    const box = range.getBoundingClientRect();
    if (box.top < 220 || box.bottom > window.innerHeight - 220) continue;
    return { left: box.left, right: box.right, y: box.top + box.height / 2, text: match[0] };
  }
  return null;
});
await page.mouse.move(word.left + 1, word.y);
await page.mouse.down();
await page.mouse.move(word.right - 1, word.y, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(700);
const picked = await page.evaluate(() => {
  const span = document.querySelector('.pdf-page[data-page="1"] .pdf-run');
  const band = document.querySelector('.pdf-sel-layer .pdf-sel');
  return {
    text: window.getSelection()?.toString().trim(),
    bands: document.querySelectorAll('.pdf-sel-layer .pdf-sel').length,
    bandWidth: band ? Math.round(band.getBoundingClientRect().width) : 0,
    nativeBg: span ? getComputedStyle(span, '::selection').backgroundColor : null,
    toolbar: document.querySelectorAll('.sel-toolbar button, .toolbar button').length,
  };
});
console.log('拖选:', word.text, JSON.stringify(picked));

await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.sel-toolbar button, .toolbar button')].find((b) => (b.title || b.textContent || '').includes('高亮'));
  btn?.click();
});
await page.waitForTimeout(900);
const hl = await page.evaluate(() => {
  const el = document.querySelector('.pdf-hl-layer .pdf-hl');
  const pageRect = document.querySelector('.pdf-page[data-page="1"]').getBoundingClientRect();
  return el ? { width: Math.round(el.getBoundingClientRect().width), pageWidth: Math.round(pageRect.width), color: getComputedStyle(el).backgroundColor } : null;
});
console.log('单词高亮:', JSON.stringify(hl));

// 真实鼠标从一行中间拖到下一行中间
const lines = await page.evaluate(() => {
  const runs = [...document.querySelectorAll('.pdf-page[data-page="1"] .pdf-run')]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.top > 240 && r.bottom < window.innerHeight - 200)
    .sort((a, b) => a.top - b.top);
  const merged = [];
  for (const r of runs) {
    const row = merged.find((m) => Math.abs(m.top - r.top) < 6);
    if (row) {
      row.left = Math.min(row.left, r.left);
      row.right = Math.max(row.right, r.right);
    } else merged.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
  }
  return merged.slice(0, 2);
});
if (lines.length === 2) {
  await page.mouse.move(lines[0].left + lines[0].right * 0.25, lines[0].top + 10);
  await page.mouse.down();
  await page.mouse.move(lines[1].left + 200, lines[1].top + 10, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(700);
}
const bands = await page.evaluate(() =>
  [...document.querySelectorAll('.pdf-page[data-page="1"] .pdf-sel-layer .pdf-sel')].map((el) => {
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width) };
  })
);
console.log('多行拖选:', JSON.stringify({ text: await page.evaluate(() => window.getSelection()?.toString().trim().slice(0, 40)), bands }));
await page.screenshot({ path: 'shots/108-installed-selection.png', timeout: 60000 });
await app.close();

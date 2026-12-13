// 安装版验收：真实书库里的 2024 卷子——整页原图 + 透明文字层，功能都在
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
await page.waitForTimeout(2500);

const view = await page.evaluate(() => {
  const pageEl = document.querySelector('.pdf-page');
  const canvas = pageEl?.querySelector('canvas');
  const run = pageEl?.querySelector('.pdf-run');
  const style = run ? getComputedStyle(run) : null;
  let ink = 0;
  let size = [0, 0];
  if (canvas) {
    size = [canvas.width, canvas.height];
    const ctx = canvas.getContext('2d');
    const data = ctx.getImageData(0, 0, size[0], size[1]).data;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 200) ink += 1;
  }
  return {
    canvases: document.querySelectorAll('.pdf-scroll canvas').length,
    canvasSize: size,
    inkRatio: Number((ink / (size[0] * size[1])).toFixed(4)),
    runColor: style?.color,
    runFont: style?.fontFamily?.slice(0, 30),
    pages: document.querySelectorAll('.pdf-page').length,
    sub: document.querySelector('.reader-sub')?.textContent?.trim(),
  };
});
console.log('原图+透明层:', JSON.stringify(view));

// 双击查词
await page.evaluate(() => {
  document.querySelector('.pdf-page[data-page="1"]')?.scrollIntoView({ block: 'start' });
});
await page.waitForTimeout(1800);
const point = await page.evaluate(() => {
  const runs = [...document.querySelectorAll('.pdf-page .pdf-run')];
  for (const run of runs) {
    const rect = run.getBoundingClientRect();
    if (rect.top < 220 || rect.bottom > window.innerHeight - 220) continue;
    const node = run.firstChild;
    if (!node || node.nodeType !== 3) continue;
    const match = /[A-Za-z]{4,}/.exec(node.textContent || '');
    if (!match) continue;
    const range = document.createRange();
    range.setStart(node, match.index);
    range.setEnd(node, match.index + match[0].length);
    const box = range.getBoundingClientRect();
    if (box.width < 2) continue;
    return { x: box.left + box.width / 2, y: box.top + box.height / 2, text: match[0] };
  }
  return null;
});
if (point) {
  await page.mouse.dblclick(point.x, point.y);
  await page.waitForTimeout(2200);
  const card = await page.evaluate(() => document.querySelector('.wordcard')?.textContent?.trim().slice(0, 60) || null);
  console.log('双击查词:', point.text, '→', card);
  await page.screenshot({ path: 'shots/104-installed-word.png', timeout: 60000 });
}
await app.close();

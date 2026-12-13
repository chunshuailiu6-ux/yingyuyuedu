// 带插图的页面：位图底子保留图片，文字区被抹掉后由真文字覆盖
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-image-page');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200));
});
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);

await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  await window.margin.articles.create({
    title: imported.title,
    paragraphs: imported.paragraphs,
    source: imported.name,
    pages: imported.pages,
    kind: imported.kind,
    pdfFile: imported.pdfFile,
  });
}, path.resolve('test-pdfs/text-and-image.pdf'));

await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1400, 1000);
  win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(3500);

const info = await page.evaluate(() => {
  const pageEl = document.querySelector('.pdf-page');
  const canvas = pageEl?.querySelector('canvas');
  const lines = [...(pageEl?.querySelectorAll('.pdf-line') || [])];
  let inkTop = 0;
  let inkMiddle = 0;
  if (canvas) {
    const ctx = canvas.getContext('2d');
    const sample = (y, h) => {
      const data = ctx.getImageData(0, Math.round(y), Math.min(canvas.width, 1200), Math.round(h)).data;
      let ink = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] < 200) ink += 1;
      return ink;
    };
    inkTop = sample(canvas.height * 0.12, canvas.height * 0.2);   // 文字区：应当被抹掉
    inkMiddle = sample(canvas.height * 0.4, canvas.height * 0.2); // 图片区：应当有东西
  }
  return {
    canvases: pageEl?.querySelectorAll('canvas').length || 0,
    lines: lines.length,
    firstLine: lines[0]?.textContent?.slice(0, 30),
    inkTop,
    inkMiddle,
    pageWidth: pageEl ? Math.round(pageEl.getBoundingClientRect().width) : 0,
  };
});
console.log('图文页:', JSON.stringify(info));

// 选中文字区第一行，看是否选中到真文字
const sel = await page.evaluate(() => {
  const line = document.querySelector('.pdf-page .pdf-line');
  const range = document.createRange();
  range.selectNodeContents(line);
  const s = window.getSelection();
  s.removeAllRanges();
  s.addRange(range);
  return s.toString().slice(0, 40);
});
console.log('选中:', JSON.stringify(sel));
await page.screenshot({ path: 'shots/71-pdf-image-page.png', timeout: 30000 });
await app.close();

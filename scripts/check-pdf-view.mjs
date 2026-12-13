// PDF 按原样显示：页面渲染、透明文字层、选中高亮、缩放
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-view');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(1000);

const file = path.resolve('test-pdfs/print-article.pdf');
const created = await page.evaluate(async (pdfPath) => {
  const [imported] = await window.margin.readDropped([pdfPath]);
  const article = await window.margin.articles.create({
    title: imported.title,
    paragraphs: imported.paragraphs,
    source: imported.name,
    pages: imported.pages,
    kind: imported.kind,
    pdfFile: imported.pdfFile,
  });
  return { id: article.id, kind: article.kind, pdfFile: article.pdfFile, pages: article.pages, parsed: imported.paragraphs.length };
}, file);
console.log('导入:', JSON.stringify(created));

await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1500, 1000);
  win.center();
});
await page.waitForTimeout(400);
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(3500);

const view = await page.evaluate(() => {
  const pages = [...document.querySelectorAll('.pdf-page')];
  const canvases = [...document.querySelectorAll('.pdf-page canvas')];
  const first = canvases[0];
  let ink = 0;
  if (first) {
    const ctx = first.getContext('2d');
    const data = ctx.getImageData(0, 0, Math.min(600, first.width), Math.min(400, first.height)).data;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 200) ink += 1;
  }
  return {
    pdfReader: Boolean(document.querySelector('.pdf-reader')),
    pages: pages.length,
    canvases: canvases.length,
    firstCanvas: first ? `${first.width}x${first.height}` : null,
    inkPixels: ink,
    textSpans: document.querySelectorAll('.pdf-text span').length,
    pageWidth: pages[0] ? Math.round(pages[0].getBoundingClientRect().width) : 0,
    subline: document.querySelector('.reader-sub')?.textContent?.replace(/\s+/g, ' ').trim(),
  };
});
console.log('视图:', JSON.stringify(view));

// 选中第一页上的一行字 → 工具栏 → 高亮
const selected = await page.evaluate(() => {
  const layer = document.querySelector('.pdf-page .pdf-text');
  const spans = [...layer.querySelectorAll('span')].filter((s) => (s.textContent || '').trim().length > 3);
  if (!spans.length) return null;
  const a = spans[0];
  const b = spans[Math.min(2, spans.length - 1)];
  const range = document.createRange();
  range.setStart(a.firstChild, 0);
  range.setEnd(b.firstChild, b.firstChild.length);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  document.querySelector('.pdf-scroll').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  return sel.toString().replace(/\s+/g, ' ').slice(0, 40);
});
console.log('选中:', JSON.stringify(selected));
await page.waitForSelector('.toolbar .swatch', { timeout: 8000 });
await page.locator('.swatch[data-color="ochre"]').click();
await page.waitForTimeout(700);

const afterHl = await page.evaluate(() => ({
  overlays: document.querySelectorAll('.pdf-hl-layer .pdf-hl').length,
  boxes: [...document.querySelectorAll('.pdf-hl-layer .pdf-hl')].map((el) => {
    const r = el.getBoundingClientRect();
    return `${Math.round(r.width)}x${Math.round(r.height)}`;
  }),
}));
console.log('高亮:', JSON.stringify(afterHl));

// 点高亮 → 弹层
if (afterHl.overlays) {
  await page.locator('.pdf-hl-layer .pdf-hl').first().click();
  await page.waitForTimeout(400);
  console.log(
    '点高亮:',
    JSON.stringify(
      await page.evaluate(() => {
        const pop = document.querySelector('.hl-pop');
        return pop ? pop.querySelector('.hl-pop-quote')?.textContent?.slice(0, 40) : null;
      })
    )
  );
}

// 重载后高亮还在
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(2500);
console.log('重载后高亮数:', await page.evaluate(() => document.querySelectorAll('.pdf-hl-layer .pdf-hl').length));

// Ctrl + 滚轮缩放
await page.mouse.move(800, 500);
await page.keyboard.down('Control');
await page.mouse.wheel(0, -120);
await page.keyboard.up('Control');
await page.waitForTimeout(1200);
const zoomed = await page.evaluate(() => ({
  pageWidth: Math.round(document.querySelector('.pdf-page').getBoundingClientRect().width),
  canvases: document.querySelectorAll('.pdf-page canvas').length,
}));
console.log('缩放后:', JSON.stringify(zoomed));

// 高亮位置是否压在刚选中的文字上
const aligned = await page.evaluate(() => {
  const layer = document.querySelector('.pdf-page .pdf-text');
  const spans = [...layer.querySelectorAll('span')].filter((s) => (s.textContent || '').trim().length > 3);
  const first = spans[0].getBoundingClientRect();
  const overlay = document.querySelector('.pdf-hl-layer .pdf-hl').getBoundingClientRect();
  return {
    spanTop: Math.round(first.top),
    overlayTop: Math.round(overlay.top),
    dx: Math.round(Math.abs(overlay.left - first.left)),
    dy: Math.round(Math.abs(overlay.top - first.top)),
  };
});
console.log('对齐:', JSON.stringify(aligned));

// 双击选词 → 词卡
const dbl = await page.evaluate(() => {
  const layer = document.querySelector('.pdf-page .pdf-text');
  const span = [...layer.querySelectorAll('span')].find((s) => /Reader|reader/.test(s.textContent || ''));
  if (!span) return null;
  const range = document.createRange();
  range.selectNodeContents(span);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  span.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  return span.textContent;
});
await page.waitForTimeout(1200);
console.log('双击:', JSON.stringify(dbl), '词卡:', await page.evaluate(() => document.querySelector('.wordcard .wc-term, .wordcard h3')?.textContent?.slice(0, 30) || null));

// 滚动 → 进度和页码
await page.evaluate(() => {
  const el = document.querySelector('.pdf-scroll');
  el.scrollTop = el.scrollHeight * 0.6;
});
await page.waitForTimeout(900);
console.log(
  '滚动:',
  JSON.stringify(
    await page.evaluate(() => ({
      sub: document.querySelector('.reader-sub')?.textContent?.replace(/\s+/g, ' ').trim(),
      progressWidth: document.querySelector('.reader-progress')?.style.width,
    }))
  )
);

await page.screenshot({ path: 'shots/65-pdf-view.png', timeout: 30000 });
await app.close();

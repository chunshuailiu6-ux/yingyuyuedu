// 文本模式下多页/多栏/双语 PDF 的行宽、行位置是否符合原 PDF
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-text-fit');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);

for (const name of ['two-column.pdf', 'bilingual.pdf', 'print-article.pdf']) {
  await page.evaluate(async (pdfPath) => {
    const [imported] = await window.margin.readDropped([pdfPath]);
    await window.margin.articles.create({
      title: imported.title,
      paragraphs: imported.paragraphs,
      source: imported.name,
      pages: imported.pages,
      kind: imported.kind,
      pdfFile: imported.pdfFile,
    });
  }, path.resolve('test-pdfs', name));
}

await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1500, 1000);
  win.center();
});
await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });

const cards = await page.locator('.card').count();
const report = [];
for (let i = 0; i < cards; i += 1) {
  await page.locator('.card').nth(i).click();
  await page.waitForTimeout(2600);
  const info = await page.evaluate(() => {
    const pageEl = document.querySelector('.pdf-page');
    const lines = [...document.querySelectorAll('.pdf-page .pdf-line')];
    const pageRect = pageEl?.getBoundingClientRect();
    let maxRight = 0;
    let ratioMin = 1;
    let ratioMax = 1;
    let overflow = 0;
    const lefts = [];
    for (const el of lines) {
      const r = el.getBoundingClientRect();
      maxRight = Math.max(maxRight, r.right - (pageRect?.left || 0));
      const target = Number(el.dataset.w || 0);
      const m = el.style.transform.match(/scaleX\(([\d.]+)\)/);
      const ratio = m ? Number(m[1]) : 1;
      ratioMin = Math.min(ratioMin, ratio);
      ratioMax = Math.max(ratioMax, ratio);
      if (pageRect && r.right - pageRect.left > pageRect.width + 1) overflow += 1;
      lefts.push(Math.round(r.left - (pageRect?.left || 0)));
    }
    const columns = [...new Set(lefts)].sort((a, b) => a - b).slice(0, 6);
    return {
      title: document.querySelector('.reader-title')?.textContent?.slice(0, 18),
      pageWidth: pageRect ? Math.round(pageRect.width) : 0,
      lines: lines.length,
      overflow,
      maxRight: Math.round(maxRight),
      ratio: [Number(ratioMin.toFixed(3)), Number(ratioMax.toFixed(3))],
      firstLefts: columns,
      text: lines.slice(0, 3).map((el) => el.textContent.slice(0, 28)),
    };
  });
  report.push(info);
  console.log(JSON.stringify(info));
  await page.locator('.icon-btn[title="返回书架"]').click();
  await page.waitForTimeout(700);
}
await app.close();

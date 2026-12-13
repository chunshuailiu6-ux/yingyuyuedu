// 两栏试卷型 PDF + 纯扫描件：能不能按原样显示
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-kinds');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);

for (const name of ['two-column.pdf', 'bilingual.pdf', 'scan-only.pdf']) {
  const info = await page.evaluate(async (pdfPath) => {
    const [imported] = await window.margin.readDropped([pdfPath]);
    if (imported.error) return { error: imported.error };
    const article = await window.margin.articles.create({
      title: imported.title,
      paragraphs: imported.paragraphs,
      source: imported.name,
      pages: imported.pages,
      kind: imported.kind,
      pdfFile: imported.pdfFile,
    });
    return { id: article.id, pages: article.pages, kind: article.kind };
  }, path.resolve('test-pdfs', name));
  console.log(name, '→', JSON.stringify(info));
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
for (let i = 0; i < cards; i += 1) {
  await page.locator('.card').nth(i).click();
  await page.waitForTimeout(2600);
  const view = await page.evaluate(() => {
    const rounds = [...document.querySelectorAll('.pdf-page')];
    const canvas = document.querySelector('.pdf-page canvas');
    let ink = 0;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      const w = Math.min(500, canvas.width);
      const h = Math.min(500, canvas.height);
      const data = ctx.getImageData(0, 0, w, h).data;
      for (let k = 0; k < data.length; k += 4) if (data[k] < 200) ink += 1;
    }
    return {
      title: document.querySelector('.reader-title')?.textContent?.slice(0, 20),
      pages: rounds.length,
      spans: document.querySelectorAll('.pdf-text span').length,
      ink,
      width: rounds[0] ? Math.round(rounds[0].getBoundingClientRect().width) : 0,
    };
  });
  console.log('打开', i, JSON.stringify(view));
  if (i === 0) await page.screenshot({ path: 'shots/66-pdf-two-column.png', timeout: 30000 });
  await page.locator('.icon-btn[title="返回书架"]').click();
  await page.waitForTimeout(800);
}
await app.close();

// 打包后的 exe 里 PDF 也能按原样渲染
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { prepareProfile } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdf-packaged');
const exe = path.resolve(process.argv[2] || 'release/win-unpacked/Margin.exe');
if (!fs.existsSync(exe)) {
  console.log('找不到', exe);
  process.exit(1);
}

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${PROFILE}`], timeout: 60000 });
const page = await app.firstWindow();
page.on('console', (m) => {
  if (m.type() === 'error') console.log('[console]', m.text().slice(0, 200));
});
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.rail', { timeout: 25000 });
await page.waitForTimeout(1200);

const created = await page.evaluate(async (pdfPath) => {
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
  return { id: article.id, kind: article.kind, pages: article.pages };
}, path.resolve('test-pdfs/print-article.pdf'));
console.log('导入:', JSON.stringify(created));

await page.reload();
await page.waitForSelector('.card', { timeout: 20000 });
await page.locator('.card').first().click();
await page.waitForTimeout(3500);
console.log(
  '渲染:',
  JSON.stringify(
    await page.evaluate(() => {
      const canvas = document.querySelector('.pdf-page canvas');
      let ink = 0;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        const data = ctx.getImageData(0, 0, Math.min(500, canvas.width), Math.min(500, canvas.height)).data;
        for (let i = 0; i < data.length; i += 4) if (data[i] < 200) ink += 1;
      }
      return {
        pages: document.querySelectorAll('.pdf-page').length,
        spans: document.querySelectorAll('.pdf-text span').length,
        ink,
        width: Math.round((document.querySelector('.pdf-page') || { getBoundingClientRect: () => ({ width: 0 }) }).getBoundingClientRect().width),
      };
    })
  )
);
await app.close();

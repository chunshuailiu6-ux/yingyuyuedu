// 打包版：真试卷打开后只有文字、排版照旧；带插图的文字版 PDF 插图还在
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-installed-textlayout');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
const source = path.join(process.env.APPDATA, 'Margin', 'data', 'pdfs', 'c73c5e67-9378-4484-870d-fe180bf2a637.pdf');
const copy = path.join(os.tmpdir(), 'exam-installed-layout.pdf');
fs.copyFileSync(source, copy);

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 90000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.rail', { timeout: 30000 });
await page.evaluate(async ([exam, figure]) => {
  for (const file of [exam, figure]) {
    const [imported] = await window.margin.readDropped([file]);
    await window.margin.articles.create({
      title: imported.name.replace(/\.pdf$/i, ''),
      paragraphs: imported.paragraphs,
      source: imported.name,
      pages: imported.pages,
      kind: imported.kind,
      pdfFile: imported.pdfFile,
    });
  }
}, [copy, path.resolve('test-pdfs/text-and-image.pdf')]);
await app.evaluate(({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0];
  win.unmaximize();
  win.setSize(1500, 1000);
  win.center();
});

async function open(title) {
  await page.evaluate(() => location.reload());
  await page.waitForSelector('.card', { timeout: 30000 });
  const t0 = Date.now();
  await page.locator('.card', { hasText: title }).first().click();
  await page.waitForSelector('.pdf-run', { timeout: 120000 });
  await page.waitForTimeout(1500);
  const info = await page.evaluate(() => {
    const pages = [...document.querySelectorAll('.pdf-page')];
    const runs = [...document.querySelectorAll('.pdf-run')];
    const first = pages[0];
    const title = runs[0];
    const style = title ? getComputedStyle(title) : null;
    const rect = title?.getBoundingClientRect();
    const pageRect = first?.getBoundingClientRect();
    return {
      pages: pages.length,
      runs: runs.length,
      canvases: document.querySelectorAll('.pdf-scroll canvas').length,
      convertBar: document.querySelectorAll('.pdf-convert').length,
      fontSize: style?.fontSize,
      color: style?.color,
      left: rect && pageRect ? Math.round(rect.left - pageRect.left) : null,
      top: rect && pageRect ? Math.round(rect.top - pageRect.top) : null,
      sub: document.querySelector('.reader-sub')?.textContent?.trim(),
      firstText: title?.textContent?.slice(0, 24),
    };
  });
  return { ...info, ms: Date.now() - t0 };
}

console.log('试卷', JSON.stringify(await open('exam-installed-layout')));
await page.screenshot({ path: 'shots/95-installed-exam-text.png', timeout: 60000 });
console.log('带插图', JSON.stringify(await open('text-and-image')));
await page.screenshot({ path: 'shots/96-installed-figure.png', timeout: 60000 });
await app.close();

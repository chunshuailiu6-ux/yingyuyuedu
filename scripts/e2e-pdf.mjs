import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

const OUT = 'shots';
fs.mkdirSync(OUT, { recursive: true });
delete process.env.ELECTRON_RUN_AS_NODE;

// 独立 profile，绝不动真实数据
const PROFILE = prepareProfile('pdf');

const pdfs = {
  single: path.resolve('test-pdfs/reading-room.pdf'),
  columns: path.resolve('test-pdfs/two-column.pdf'),
  scan: path.resolve('test-pdfs/scan-only.pdf'),
  printed: path.resolve('test-pdfs/print-article.pdf'),
};

const logs = [];

async function launch() {
  const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
  const page = await app.firstWindow();
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') logs.push(`[${msg.type()}] ${msg.text()}`);
  });
  page.on('pageerror', (err) => logs.push(`[pageerror] ${err.message}`));
  await page.waitForSelector('.rail', { timeout: 20000 });
  await page.waitForTimeout(1200);
  return { app, page };
}

const shot = async (page, name) => {
  await page.waitForTimeout(700);
  try {
    await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 40000 });
    console.log('shot', name);
  } catch (err) {
    console.log('shot FAILED', name, String(err).split('\n')[0]);
  }
};

// The native file dialog cannot be driven, so answer it from the main process.
async function nextFile(app, filePath) {
  await app.evaluate(async ({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
  }, filePath);
}

const back = (page) => page.locator('.reader-top button[title="返回书架"]').click();

async function importVia(app, page, filePath) {
  await nextFile(app, filePath);
  await page.locator('.rail .btn-primary').click();
  await page.waitForSelector('.modal', { timeout: 8000 });
  await page.locator('.tab-row button:has-text("从文件导入")').click();
  await page.locator('.modal button:has-text("选择文件")').click();
}

async function readerState(page) {
  return page.evaluate(() => {
    const map = new Map();
    for (const el of document.querySelectorAll('.sent[data-pi]')) {
      const pi = Number(el.dataset.pi);
      map.set(pi, `${map.get(pi) || ''} ${el.textContent.trim()}`);
    }
    const paragraphs = [...map.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, text]) => text.trim());
    return {
      title: document.querySelector('.reader-title')?.textContent || '',
      sub: document.querySelector('.reader-sub')?.textContent || '',
      paragraphs,
    };
  });
}

console.log('data reset:', PROFILE);

let { app, page } = await launch();

try {
  // 0. the import dialog now advertises PDF
  await page.locator('.rail .btn-primary').click();
  await page.waitForSelector('.modal', { timeout: 8000 });
  await page.locator('.tab-row button:has-text("从文件导入")').click();
  await shot(page, '18-import-dialog-pdf');
  await page.locator('.modal button[title="关闭"]').click();
  await page.waitForTimeout(400);

  // 1. single column PDF
  await importVia(app, page, pdfs.single);
  await page.waitForSelector('.article-body .sent', { timeout: 20000 });
  await page.waitForTimeout(900);
  let state = await readerState(page);
  console.log('single:', JSON.stringify({ title: state.title, sub: state.sub, paragraphs: state.paragraphs.length }));
  console.log('single first:', state.paragraphs[0]?.slice(0, 110));
  await shot(page, '19-pdf-reader');

  // back to the library to check the card meta
  await back(page);
  await page.waitForTimeout(700);
  const cardMeta = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.card-meta')).map((el) => el.textContent.trim())
  );
  console.log('cards:', JSON.stringify(cardMeta));
  await shot(page, '20-pdf-library');

  // 2. two column PDF
  await importVia(app, page, pdfs.columns);
  await page.waitForSelector('.article-body .sent', { timeout: 20000 });
  await page.waitForTimeout(800);
  state = await readerState(page);
  console.log('columns:', JSON.stringify({ title: state.title, paragraphs: state.paragraphs.length }));
  console.log('columns order:', JSON.stringify(state.paragraphs.map((p) => p.slice(0, 34))));
  await shot(page, '21-pdf-columns');

  // 3. scanned PDF: no text layer
  await back(page);
  await page.waitForTimeout(500);
  await importVia(app, page, pdfs.scan);
  await page.waitForTimeout(1800);
  const toast = await page.evaluate(() => document.querySelector('.toast')?.textContent || '');
  console.log('scan toast:', toast);
  await shot(page, '22-pdf-scan-error');

  // 4. persistence: reopen the first PDF article
  await page.waitForTimeout(900);
  await page.locator('.card').first().click();
  await page.waitForSelector('.article-body .sent', { timeout: 10000 });
  state = await readerState(page);
  console.log('reopened:', JSON.stringify({ title: state.title, sub: state.sub }));

  // 5. a real multi-page PDF printed by Chromium (embedded fonts, 4 pages)
  await back(page);
  await page.waitForTimeout(500);
  await importVia(app, page, pdfs.printed);
  await page.waitForSelector('.article-body .sent', { timeout: 20000 });
  await page.waitForTimeout(900);
  state = await readerState(page);
  console.log('printed:', JSON.stringify({ title: state.title, sub: state.sub, paragraphs: state.paragraphs.length }));
  console.log('printed first:', state.paragraphs[0]?.slice(0, 100));
  await shot(page, '23-pdf-printed');

  // 6. the library with three PDF cards
  await back(page);
  await page.waitForTimeout(700);
  const cards = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.card')).map((card) => ({
      title: card.querySelector('.card-title')?.textContent,
      meta: card.querySelector('.card-meta')?.textContent.trim(),
    }))
  );
  console.log('library cards:', JSON.stringify(cards));
  await shot(page, '24-pdf-library-final');
} finally {
  console.log('--- console ---', logs.length ? logs.slice(0, 8).join('\n') : '(none)');
  await app.close().catch(() => {});
}

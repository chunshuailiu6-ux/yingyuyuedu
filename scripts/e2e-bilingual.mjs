import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

const OUT = 'shots';
fs.mkdirSync(OUT, { recursive: true });
delete process.env.ELECTRON_RUN_AS_NODE;

// 独立 profile，绝不动真实数据
const PROFILE = prepareProfile('bilingual');

console.log('data reset:', PROFILE);

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
const logs = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') logs.push(`[error] ${msg.text()}`);
});
page.on('pageerror', (err) => logs.push(`[pageerror] ${err.message}`));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(1000);

const target = path.resolve('test-pdfs/bilingual.pdf');
await app.evaluate(async ({ dialog }, filePath) => {
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
}, target);

await page.locator('.rail .btn-primary').click();
await page.waitForSelector('.modal', { timeout: 8000 });
await page.locator('.tab-row button:has-text("从文件导入")').click();
await page.locator('.modal button:has-text("选择文件")').click();
await page.waitForSelector('.article-body', { timeout: 20000 });
await page.waitForTimeout(4000);

const state = await page.evaluate(() => {
  const sent = Array.from(document.querySelectorAll('.sent')).map((el) => el.textContent.trim());
  const zh = Array.from(document.querySelectorAll('.sent-zh')).map((el) => el.textContent.trim());
  const cjk = /[\u4e00-\u9fff]/;
  return {
    title: document.querySelector('.reader-title')?.textContent || '',
    sub: document.querySelector('.reader-sub')?.textContent || '',
    sentences: sent,
    englishOnly: sent.every((text) => !cjk.test(text)),
    translations: zh,
    withChinese: zh.filter((text) => cjk.test(text)).length,
    radicals: sent.concat(zh).filter((text) => /[\u2e80-\u2fdf]/.test(text)).length,
    cols: document.querySelectorAll('.article-body .col').length,
  };
});

console.log('title:', state.title);
console.log('sub:', state.sub.replace(/\s+/g, ' '));
console.log('sentences:', state.sentences.length, '| english only:', state.englishOnly);
console.log('translations:', state.translations.length, '| with chinese:', state.withChinese);
console.log('kangxi radicals left:', state.radicals);
state.sentences.forEach((text, i) => console.log(`  ${i}. ${text.slice(0, 70)}  ||  ${(state.translations[i] || '').slice(0, 40)}`));

await page.screenshot({ path: `${OUT}/27-bilingual-pdf.png`, timeout: 40000 });
console.log('shot 27-bilingual-pdf');

const articleFile = fs
  .readdirSync(path.join(PROFILE, 'data', 'articles'))
  .map((f) => path.join(PROFILE, 'data', 'articles', f))[0];
const stored = JSON.parse(fs.readFileSync(articleFile, 'utf8'));
console.log('stored paragraphs:', stored.paragraphs.length, '| translations:', (stored.translations || []).length);
console.log('stored first:', JSON.stringify(stored.paragraphs[0]?.slice(0, 60)));
console.log('stored trans:', JSON.stringify((stored.translations || [])[0]?.slice(0, 40)));

console.log('--- console ---');
console.log(logs.length ? logs.join('\n') : '(none)');

await app.close();

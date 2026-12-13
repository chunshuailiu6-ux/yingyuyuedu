// 老文章补正文：打开 2024 试卷后，段落/字数应当补上；页面渲染不受影响
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('backfill');
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(PROFILE, 'data'), { recursive: true });
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
const before = await page.evaluate(async () => {
  const list = await window.margin.articles.list();
  return list.filter((a) => a.kind === 'pdf').map((a) => ({ title: a.title.slice(0, 14), words: a.wordCount }));
});
await page.locator('.card', { hasText: '2024' }).first().click();
await page.waitForTimeout(9000);
const after = await page.evaluate(async () => {
  const list = await window.margin.articles.list();
  return list.filter((a) => a.kind === 'pdf').map((a) => ({ title: a.title.slice(0, 14), words: a.wordCount }));
});
const lines = await page.evaluate(() => document.querySelectorAll('.pdf-line').length);
console.log('补前:', JSON.stringify(before));
console.log('补后:', JSON.stringify(after), '行', lines);
await app.close();

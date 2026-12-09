import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;

// 独立 profile，绝不动真实数据
const PROFILE = prepareProfile('audit');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(800);

const collect = async (label) => {
  const data = await page.evaluate(() => {
    const latin = /[A-Za-z]/;
    const texts = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const raw = walker.currentNode.nodeValue || '';
      const value = raw.replace(/\s+/g, ' ').trim();
      if (!value || !latin.test(value)) continue;
      const el = walker.currentNode.parentElement;
      if (!el) continue;
      if (el.closest('.article-body')) continue; // article text is English on purpose
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      texts.push(`${el.className || el.tagName}: ${value}`);
    }
    const attrs = [];
    document.querySelectorAll('[title], [placeholder], [aria-label], [alt]').forEach((el) => {
      if (el.closest('.article-body')) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      for (const name of ['title', 'placeholder', 'aria-label', 'alt']) {
        const value = el.getAttribute(name);
        if (value && /[A-Za-z]/.test(value)) attrs.push(`${name}="${value}"`);
      }
    });
    return { texts: [...new Set(texts)], attrs: [...new Set(attrs)] };
  });
  console.log(`\n### ${label}`);
  data.texts.forEach((t) => console.log('  T ' + t));
  data.attrs.forEach((t) => console.log('  A ' + t));
};

await collect('library');

for (const name of ['收藏', '笔记', '设置']) {
  const btn = page.locator(`.rail button:has-text("${name}")`).first();
  if (await btn.count()) {
    await btn.click();
    await page.waitForTimeout(500);
    await collect(name);
  }
}

await page.locator('.rail button:has-text("书架")').first().click();
await page.waitForTimeout(400);
await page.locator('.card').filter({ hasText: 'Quiet' }).first().click();
await page.waitForSelector('.article-body .sent', { timeout: 15000 });
await page.waitForTimeout(1500);
await collect('reader');

await page.locator('.reader-top .icon-btn[title="排版"]').click();
await page.waitForTimeout(400);
await collect('reader prefs');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

await page.locator('.reader-top button[title="返回书架"]').click();
await page.waitForTimeout(500);
await page.locator('.rail .btn-primary').click();
await page.waitForTimeout(600);
await collect('import dialog');
await page.keyboard.press('Escape');
await page.waitForTimeout(400);

await app.close();

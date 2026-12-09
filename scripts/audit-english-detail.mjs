import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;

// 独立 profile，绝不动真实数据
const PROFILE = prepareProfile('audit-detail');

const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
const logs = [];
page.on('console', (m) => {
  if (m.type() === 'error') logs.push(m.text());
});
page.on('pageerror', (e) => logs.push(e.message));
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(900);
await page.locator('.card').filter({ hasText: 'Quiet' }).first().click();
await page.waitForSelector('.article-body .sent', { timeout: 15000 });
await page.waitForTimeout(1200);

const dump = async (label) => {
  const data = await page.evaluate(() => {
    const latin = /[A-Za-z]/;
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const value = (walker.currentNode.nodeValue || '').replace(/\s+/g, ' ').trim();
      if (!value || !latin.test(value)) continue;
      const el = walker.currentNode.parentElement;
      if (!el || el.closest('.article-body') || el.closest('.card-title')) continue;
      const rect = el.getBoundingClientRect();
      if (!rect.width && !rect.height) continue;
      out.push(`${el.className || el.tagName}: ${value.slice(0, 70)}`);
    }
    const attrs = [];
    document.querySelectorAll('[title], [placeholder], [aria-label]').forEach((el) => {
      if (el.closest('.article-body')) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width && !rect.height) return;
      for (const name of ['title', 'placeholder', 'aria-label']) {
        const value = el.getAttribute(name);
        if (value && /[A-Za-z]/.test(value) && !/^The Quiet/.test(value)) attrs.push(`${name}="${value}"`);
      }
    });
    return { out: [...new Set(out)], attrs: [...new Set(attrs)] };
  });
  console.log(`\n### ${label}`);
  data.out.forEach((t) => console.log('  T ' + t));
  data.attrs.forEach((t) => console.log('  A ' + t));
};

// double click a word -> word card, then open the inspector
const box = await page.evaluate(() => {
  const sent = document.querySelector('.article-body .sent');
  const range = document.createRange();
  const node = document.createTreeWalker(sent, NodeFilter.SHOW_TEXT).nextNode();
  range.setStart(node, 6);
  range.setEnd(node, 17);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  const rect = range.getBoundingClientRect();
  return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
});
await page.mouse.dblclick(box.x, box.y);
await page.waitForTimeout(2500);
await dump('word card');

await page.locator('.wc-actions .act:has-text("详情")').click();
await page.waitForTimeout(2000);
await dump('inspector');

await page.locator('.inspector .icon-btn').first().click();
await page.waitForTimeout(400);
await page.locator('.reader-top .icon-btn[title="排版"]').click();
await page.waitForTimeout(400);
await dump('prefs popover');

console.log('\n--- console ---', logs.length ? logs.slice(0, 3).join(' | ') : '(none)');
await page.screenshot({ path: 'shots/40-chinese-ui.png', timeout: 40000 });
await app.close();

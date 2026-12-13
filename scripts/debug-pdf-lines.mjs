import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdfdbg');
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(PROFILE, 'data'), { recursive: true });
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
const out = await page.evaluate(async () => {
  const metas = await window.margin.articles.list();
  const pdfMeta = metas.find((m) => m.kind === 'pdf');
  const payload = await window.margin.pdfData(pdfMeta.id);
  const api = window.__marginPdf;
  const doc = await api.openPdf(payload.data);
  const result = [];
  for (const index of [1, 2]) {
    const p = await doc.getPage(index + 1);
    const textContent = await p.getTextContent();
    const items = textContent.items.slice(0, 3).map((it) => ({ str: (it.str || '').slice(0, 16), w: it.width }));
    const lines = await api.pageLines(p);
    result.push({ index, items: textContent.items.length, sample: items, lines: lines.length, firstLine: lines[0]?.str?.slice(0, 30) || null });
  }
  return { title: pdfMeta.title, pages: pdfMeta.pages, result };
});
console.log(JSON.stringify(out, null, 1).slice(0, 1600));
await app.close();

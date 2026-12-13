import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('pdfdbg2');
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(PROFILE, 'data'), { recursive: true });
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
page.on('console', (m) => console.log('[console]', m.type(), m.text().slice(0, 220)));
page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 300)));
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
const out = await page.evaluate(async () => {
  const metas = await window.margin.articles.list();
  const target = metas.find((m) => m.kind === 'pdf' && m.title.includes('2024'));
  const payload = await window.margin.pdfData(target.id);
  const api = window.__marginPdf;
  const doc = await api.openPdf(payload.data);
  const p = await doc.getPage(2);
  const tc = await p.getTextContent();
  let ops = 0;
  try {
    const opList = await p.getOperatorList();
    ops = opList.fnArray.length;
  } catch (err) {
    return { error: 'oplist ' + err.message };
  }
  const raw = await p.getTextContent({ includeMarkedContent: true, disableNormalization: true });
  return {
    title: target.title,
    items: tc.items.length,
    itemsIncludeMarked: raw.items.length,
    ops,
    styles: Object.keys(tc.styles || {}).length,
    sample: raw.items.slice(0, 6).map((it) => (it.str === undefined ? `{${it.type}}` : it.str.slice(0, 20))),
  };
});
console.log(JSON.stringify(out, null, 1).slice(0, 1200));
await app.close();

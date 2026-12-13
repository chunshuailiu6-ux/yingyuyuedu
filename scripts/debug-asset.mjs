import { _electron as electron } from 'playwright-core';

delete process.env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
const out = await page.evaluate(async () => {
  const has = typeof window.margin?.pdfAsset;
  let viaBridge = null;
  let err = null;
  try {
    const bytes = await window.margin.pdfAsset({ kind: 'cmaps', name: 'GBK-EUC-H' });
    viaBridge = bytes && bytes.byteLength !== undefined ? bytes.byteLength : JSON.stringify(bytes);
  } catch (e) { err = String(e.message).slice(0, 120); }
  let viaApi = null;
  try {
    const { api } = await import('./assets/index.js').catch(() => ({ api: null }));
    viaApi = api ? typeof api.pdfAsset : 'no-import';
  } catch (e) { viaApi = 'err'; }
  return { has, viaBridge, err, viaApi };
});
console.log(JSON.stringify(out));
await app.close();

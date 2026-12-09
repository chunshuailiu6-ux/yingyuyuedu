import { _electron as electron } from 'playwright-core';

delete process.env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });

const texts = [
  'Every reader keeps a private library, even when the shelves are empty.',
  'Reading is a slow technology.',
  'It asks for a chair, a lamp, and the willingness to be detained by a single paragraph while the rest of the day argues for your attention.',
  'Attention is not a spotlight but a hand that keeps returning to the same sentence.',
  'So keep a pencil near.',
  'resilient',
  'on the whole',
];
const out = await page.evaluate(async (list) => {
  const started = Date.now();
  const results = await Promise.all(
    list.map(async (text) => {
      const t0 = Date.now();
      try {
        const res = await window.margin.translate({ text });
        return {
          q: text.slice(0, 24),
          ms: Date.now() - t0,
          ok: res.ok,
          provider: res.result?.provider || '',
          error: res.error || '',
          tr: (res.result?.translation || '').slice(0, 30),
        };
      } catch (err) {
        return { q: text.slice(0, 24), thrown: String(err).slice(0, 60) };
      }
    })
  );
  return { total: Date.now() - started, results };
}, texts);
console.log('total ms:', out.total);
console.log(JSON.stringify(out.results, null, 1));
await app.close();

import { _electron as electron } from 'playwright-core';
delete process.env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ['.'], cwd: process.cwd() });
const page = await app.firstWindow();
await page.waitForSelector('.rail');
await page.waitForTimeout(300);
for (const text of ['take for granted', 'willing to be detained', 'in the long run', 'The quiet architecture of attention', 'A good book is willing to be detained.']) {
  const res = await page.evaluate(async (t) => await window.margin.translate({ text: t }), text);
  const d = res.result || {};
  console.log('===', JSON.stringify(text), '|', d.provider, '|', d.kind, '| ms:', d.latency);
  console.log('   brief:', (d.brief || '').slice(0, 120));
  console.log('   defs:', JSON.stringify((d.entries || []).flatMap((e) => e.defs).slice(0, 3)));
  if (res.error) console.log('   ERROR:', res.error);
}
await app.close();

import { _electron as electron } from 'playwright-core';

delete process.env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ['.'], cwd: process.cwd() });
const page = await app.firstWindow();
await page.waitForSelector('.rail');
await page.waitForTimeout(400);

for (const text of ['serendipity', 'willing to be detained', 'blorptastic', 'The quiet architecture of attention', 'detained']) {
  const res = await page.evaluate(async (t) => {
    const r = await window.margin.translate({ text: t });
    return r;
  }, text);
  const d = res.result || {};
  console.log('===', JSON.stringify(text), '| provider:', d.provider, '| kind:', d.kind, '| cached:', d.cached, '| ms:', d.latency);
  console.log('   brief:', (d.brief || '').slice(0, 160));
  console.log('   phonetic:', JSON.stringify(d.phonetic), '| forms:', JSON.stringify((d.forms || []).slice(0, 3)));
  console.log('   examples:', (d.examples || []).length, '| first:', JSON.stringify(((d.examples || [])[0] || {}).en || '').slice(0, 110));
  if (res.error) console.log('   ERROR:', res.error);
}

await app.close();

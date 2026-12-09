import fs from 'node:fs';
import path from 'node:path';

const file = path.join(process.env.TEMP, 'ting-aside', 'dist__electron__assets__index-CltSftnk.css');
const css = fs.readFileSync(file, 'utf8');
const rules = css.split('}').map((r) => r.trim()).filter(Boolean);

const want = process.argv[2] ? new RegExp(process.argv[2], 'i') : /sentence|article/i;
const hits = [];
for (const rule of rules) {
  const idx = rule.indexOf('{');
  if (idx < 0) continue;
  const sel = rule.slice(0, idx);
  const body = rule.slice(idx + 1);
  if (!want.test(sel)) continue;
  if (!/font-size|line-height|padding|margin|max-width|color/.test(body)) continue;
  hits.push({ sel, body });
}
console.log('rules:', hits.length);
const seen = new Set();
for (const { sel, body } of hits) {
  const key = sel + body;
  if (seen.has(key)) continue;
  seen.add(key);
  if (sel.length > 220) continue;
  console.log(`\n${sel}\n   { ${body.slice(0, 400)} }`);
}

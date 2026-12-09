import fs from 'node:fs';
import path from 'node:path';

const file = path.join(process.env.APPDATA, 'ting_en', 'ting', 'tmp', 'inner-min.css');
const css = fs.readFileSync(file, 'utf8');
const rules = css.split('}').map((r) => r.trim()).filter(Boolean);

const patterns = [
  /^#article\s*$/,
  /^#article\{/,
  /^#article,?$/,
  /p\.paragraph/,
  /\.paragraph\s*$/,
  /\.article\s*$/,
  /^\.chinese/,
  /\.chinese\b/,
  /body\.widescreen/,
  /^body\{/,
  /^\.sentence/,
  /w\b.*font-size/,
  /\.basicInfo/,
];

const out = [];
for (const rule of rules) {
  const idx = rule.indexOf('{');
  if (idx < 0) continue;
  const sel = rule.slice(0, idx).trim();
  const body = rule.slice(idx + 1).trim();
  if (sel.length > 160) continue;
  if (!patterns.some((p) => p.test(sel))) continue;
  if (!/font-size|line-height|margin|padding|column|width|color/.test(body)) continue;
  out.push(`${sel} { ${body} }`);
}
const seen = new Set();
for (const line of out) {
  if (seen.has(line)) continue;
  seen.add(line);
  console.log(line);
}
console.log('total rules in file:', rules.length, 'matched:', seen.size);

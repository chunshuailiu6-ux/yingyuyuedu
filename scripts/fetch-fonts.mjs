// Downloads the display/reading/UI fonts we bundle locally so the app works offline.
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('src/assets/fonts');
fs.mkdirSync(OUT, { recursive: true });

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const FAMILIES = [
  {
    key: 'fraunces',
    url: 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,300..800&display=swap',
    subsets: ['latin', 'latin-ext'],
  },
  {
    key: 'newsreader',
    url: 'https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,200..700;1,6..72,200..600&display=swap',
    subsets: ['latin', 'latin-ext'],
  },
  {
    key: 'plexmono',
    url: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&display=swap',
    subsets: ['latin', 'latin-ext'],
  },
  {
    key: 'plexsans',
    url: 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&display=swap',
    subsets: ['latin', 'latin-ext'],
  },
];

const css = [];

for (const fam of FAMILIES) {
  const res = await fetch(fam.url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${fam.key}: ${res.status}`);
  const text = await res.text();

  // Split into "/* subset */ @font-face {...}" chunks.
  const chunks = text.split('/*').slice(1).map((c) => '/*' + c);
  let kept = 0;
  for (const chunk of chunks) {
    const subset = (chunk.match(/^\/\*\s*([a-z0-9-]+)\s*\*\//) || [])[1];
    if (!subset || !fam.subsets.includes(subset)) continue;
    const url = (chunk.match(/url\((https:[^)]+)\)/) || [])[1];
    if (!url) continue;
    const fname = `${fam.key}-${subset}-${kept}.woff2`;
    const bin = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!bin.ok) throw new Error(`${fname}: ${bin.status}`);
    fs.writeFileSync(path.join(OUT, fname), Buffer.from(await bin.arrayBuffer()));
    css.push(chunk.replace(url, `./assets/fonts/${fname}`).trim());
    kept++;
  }
  console.log(fam.key, 'subsets kept:', kept);
}

fs.writeFileSync(path.resolve('src/fonts.css'), css.join('\n\n') + '\n');
console.log('wrote src/fonts.css');

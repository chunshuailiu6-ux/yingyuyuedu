import asar from 'file:///D:/yingyuyuedu/node_modules/.pnpm/@electron+asar@3.4.1/node_modules/@electron/asar/lib/asar.js';
import fs from 'node:fs';
import path from 'node:path';

const archive = 'C:/Program Files (x86)/ting_en/resources/app.asar';
const outDir = path.join(process.env.TEMP, 'ting-aside');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const all = asar.listPackage(archive);
const wanted = all.filter((p) => /\.(css|html)$/i.test(p) && !/node_modules/i.test(p) && !/\.map$/i.test(p));
console.log('css/html entries:', wanted.length);

let kept = 0;
for (const rel of wanted) {
  const stripped = rel.replace(/^[\\/]/, '');
  const candidates = [rel, stripped, stripped.replace(/\\/g, '/'), stripped.replace(/\//g, '\\')];
  let buf = null;
  for (const c of candidates) {
    try {
      buf = asar.extractFile(archive, c);
      if (buf && buf.length) break;
    } catch {
      buf = null;
    }
  }
  if (!buf) {
    console.log('miss', rel);
    continue;
  }
  const name = stripped.replace(/[\\/]/g, '__');
  fs.writeFileSync(path.join(outDir, name), buf);
  kept += 1;
  console.log(String(buf.length).padStart(9), name);
}
console.log('extracted:', kept, '->', outDir);

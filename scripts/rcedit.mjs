import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

// electron-builder normally embeds the icon and version info with rcedit,
// which it fetches inside the winCodeSign archive. That archive contains
// macOS symlinks that Windows refuses to create without Developer Mode, so
// we turn that step off and stamp the executable ourselves using the copy of
// rcedit that ships in the same (partially extracted) cache.

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const exe = path.resolve('release/win-unpacked/Margin.exe');
const icon = path.resolve('build/icon.ico');

if (!fs.existsSync(exe)) {
  console.log('[rcedit] skipped: release/win-unpacked/Margin.exe not found');
  process.exit(0);
}

const cacheRoot = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'electron-builder',
  'Cache',
  'winCodeSign'
);

const candidates = [];
if (fs.existsSync(cacheRoot)) {
  for (const dir of fs.readdirSync(cacheRoot)) {
    const file = path.join(cacheRoot, dir, 'rcedit-x64.exe');
    if (fs.existsSync(file)) candidates.push(file);
  }
}

if (!candidates.length) {
  console.log('[rcedit] skipped: rcedit-x64.exe not found in the electron-builder cache');
  process.exit(0);
}

const version = pkg.version || '1.0.0';
const args = [
  exe,
  ...(fs.existsSync(icon) ? ['--set-icon', icon] : []),
  '--set-file-version', version,
  '--set-product-version', version,
  '--set-version-string', 'ProductName', 'Margin 页边',
  '--set-version-string', 'FileDescription', 'Margin 页边 — 英文阅读工作台',
  '--set-version-string', 'CompanyName', 'Margin',
  '--set-version-string', 'LegalCopyright', 'Margin',
];

const res = spawnSync(candidates[0], args, { stdio: 'inherit' });
if (res.status !== 0) {
  console.log('[rcedit] failed with code', res.status);
  process.exit(0);
}
console.log('[rcedit] stamped', path.relative(process.cwd(), exe));

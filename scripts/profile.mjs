import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * 测试脚本用的独立 Electron profile。
 * 真实书库在 %APPDATA%\Margin，这里给每次运行一个 %TEMP%\margin-<name>-profile，
 * 脚本只清理这个临时目录，永远不会碰用户数据。
 */
export function prepareProfile(name = 'test') {
  const dir = path.join(os.tmpdir(), `margin-${name}-profile`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function profileArgs(dir) {
  return ['.', `--user-data-dir=${dir}`];
}

export function profileDataDir(dir) {
  return path.join(dir, 'data');
}

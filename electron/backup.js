/**
 * 书库自动备份。
 *
 * 数据在 %APPDATA%\Margin\data，备份放在它隔壁的 %APPDATA%\Margin-backups：
 * 万一 data 被误删（重装、清理脚本、手滑），最近的快照还在，可以整份拷回来。
 * 每次启动检查一次，只在内容真的变化时才留新的一份，最多保留 KEEP 份。
 */
const fs = require('fs');
const path = require('path');

const KEEP = 8;

function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(
    date.getMinutes()
  )}${p(date.getSeconds())}`;
}

/** 内容指纹：文件数量 + 总字节 + 最新修改时间，够判断“有没有变”。 */
function signature(root) {
  let files = 0;
  let bytes = 0;
  let newest = 0;
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        try {
          const st = fs.statSync(full);
          files += 1;
          bytes += st.size;
          newest = Math.max(newest, st.mtimeMs);
        } catch {
          /* ignore */
        }
      }
    }
  };
  walk(root);
  return { files, bytes, newest };
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dest);
    else fs.copyFileSync(src, dest);
  }
}

function listSnapshots(backupRoot) {
  try {
    return fs
      .readdirSync(backupRoot, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() && /^(\d{8}-\d{6}|manual-[0-9-]+|before-restore-[0-9-]+)$/.test(entry.name)
      )
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

function countArticles(dataDir) {
  try {
    return fs.readdirSync(path.join(dataDir, 'articles')).filter((f) => f.endsWith('.json')).length;
  } catch {
    return 0;
  }
}

/**
 * 用某一份快照覆盖当前书库。
 * 覆盖前先把“现在的样子”另存一份，恢复本身也可以反悔。
 */
function restore(backupRoot, dataDir, name) {
  const snapshots = fs
    .readdirSync(backupRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const target = name && snapshots.includes(name) ? name : snapshots[snapshots.length - 1];
  if (!target) return { ok: false, error: '还没有任何备份' };

  const src = path.join(backupRoot, target, 'data');
  if (!fs.existsSync(src)) return { ok: false, error: '这份备份不完整，换一份再试' };
  if (countArticles(src) === 0) return { ok: false, error: '这份备份里没有文章' };

  let safetyDir = '';
  if (fs.existsSync(dataDir) && countArticles(dataDir) > 0) {
    safetyDir = path.join(backupRoot, `before-restore-${stamp()}`);
    copyDir(dataDir, path.join(safetyDir, 'data'));
  }

  fs.rmSync(dataDir, { recursive: true, force: true });
  copyDir(src, dataDir);

  return { ok: true, snapshot: target, articles: countArticles(dataDir), safety: safetyDir };
}

/**
 * 启动时调用。返回 { dir, snapshots, created }.
 * data 里没有文章时就跳过，避免把空书库写进备份。
 */
function snapshot(dataDir, backupRoot, options = {}) {
  const keep = options.keep || KEEP;
  fs.mkdirSync(backupRoot, { recursive: true });

  let articleCount = 0;
  try {
    articleCount = fs
      .readdirSync(path.join(dataDir, 'articles'))
      .filter((f) => f.endsWith('.json')).length;
  } catch {
    articleCount = 0;
  }

  const sig = signature(dataDir);
  const stateFile = path.join(backupRoot, 'last.json');
  const last = readJson(stateFile, null);
  const changed =
    !last ||
    last.files !== sig.files ||
    last.bytes !== sig.bytes ||
    last.newest !== sig.newest;

  let created = null;
  if (articleCount > 0 && changed) {
    created = stamp();
    const dest = path.join(backupRoot, created, 'data');
    copyDir(dataDir, dest);
    fs.writeFileSync(
      path.join(backupRoot, created, 'meta.json'),
      JSON.stringify({ createdAt: Date.now(), articles: articleCount, bytes: sig.bytes }, null, 1),
      'utf8'
    );
    fs.writeFileSync(stateFile, JSON.stringify({ ...sig, at: Date.now() }), 'utf8');

    const all = listSnapshots(backupRoot).filter((name) => /^\d{8}-\d{6}$/.test(name));
    for (const old of all.slice(0, Math.max(0, all.length - keep))) {
      fs.rmSync(path.join(backupRoot, old), { recursive: true, force: true });
    }
  }

  const snapshots = listSnapshots(backupRoot).filter((name) => /^\d{8}-\d{6}$/.test(name));
  const latest = snapshots.length ? snapshots[snapshots.length - 1] : '';
  return {
    dir: backupRoot,
    snapshots: snapshots.length,
    latest,
    latestMeta: latest ? readJson(path.join(backupRoot, latest, 'meta.json'), null) : null,
    created,
  };
}

module.exports = { snapshot, restore, listSnapshots, countArticles, signature, KEEP };

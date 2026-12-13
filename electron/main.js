'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, Menu, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { Store, DEFAULT_SETTINGS } = require('./store');
const translate = require('./translate');
const { extractPdf } = require('./pdf-text');
const backup = require('./backup');

const isDev = process.env.MARGIN_DEV === '1';
const DEV_URL = process.env.MARGIN_DEV_URL || 'http://localhost:5173';

let win = null;
let store = null;
let backupInfo = { dir: '', snapshots: 0, latest: '', latestMeta: null, created: null };

/** 数据在 %APPDATA%\Margin\data，备份在隔壁的 %APPDATA%\Margin-backups。 */
function backupRoot() {
  return path.join(path.dirname(app.getPath('userData')), 'Margin-backups');
}

function runBackup() {
  try {
    backupInfo = backup.snapshot(path.join(app.getPath('userData'), 'data'), backupRoot());
  } catch (err) {
    backupInfo = { dir: backupRoot(), snapshots: 0, latest: '', latestMeta: null, created: null, error: err.message };
  }
  return backupInfo;
}

function decodeBuffer(buf) {
  const raw = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? buf.subarray(3) : buf;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    try {
      return new TextDecoder('gbk').decode(raw);
    } catch {
      return raw.toString('utf8');
    }
  }
}

function readTextFile(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length > 24 * 1024 * 1024) throw new Error('文件太大（上限 24MB）');
  return decodeBuffer(buf);
}

// PDF 不做重排：原文件复制进 data/pdfs，阅读页按页原样渲染。
function pdfDir() {
  const dir = path.join(app.getPath('userData'), 'data', 'pdfs');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function readImport(filePath) {
  const name = path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const stat = fs.statSync(filePath);
  if (stat.size > 200 * 1024 * 1024) throw new Error('文件太大（上限 200MB）');

  if (ext === '.pdf') {
    // 页面按 PDF 本身显示，文本只用来统计字数、查词上下文和搜索
    const parsed = await extractPdf(filePath, { fileName: name, allowEmpty: true });
    const pdfFile = `${crypto.randomUUID()}.pdf`;
    fs.copyFileSync(filePath, path.join(pdfDir(), pdfFile));
    return {
      name,
      path: filePath,
      ext,
      kind: 'pdf',
      pdfFile,
      paragraphs: parsed.paragraphs,
      title: parsed.title,
      pages: parsed.pages,
    };
  }
  return { name, path: filePath, ext, text: readTextFile(filePath) };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1340,
    height: 900,
    minWidth: 1020,
    minHeight: 680,
    frame: false,
    show: false,
    backgroundColor: '#FFFFFF',
    title: '页边',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  const emitMaximized = () => {
    if (win && !win.isDestroyed()) win.webContents.send('win:maximized', win.isMaximized());
  };
  win.on('maximize', emitMaximized);
  win.on('unmaximize', emitMaximized);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    const current = win.webContents.getURL();
    if (url !== current) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  if (isDev) {
    win.loadURL(DEV_URL);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  win.on('closed', () => {
    win = null;
  });
}

// ------------------------------------------------------------------ IPC
function registerIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    dataDir: store.dataDir(),
    backupDir: backupInfo.dir,
    backupCount: backupInfo.snapshots,
    backupLatest: backupInfo.latest,
    platform: process.platform,
    isDev,
  }));

  ipcMain.handle('backup:open', () => {
    const dir = backupInfo.dir || backupRoot();
    fs.mkdirSync(dir, { recursive: true });
    shell.openPath(dir);
    return dir;
  });

  ipcMain.handle('backup:now', () => runBackup());

  ipcMain.handle('backup:restore', () => {
    const dataDir = path.join(app.getPath('userData'), 'data');
    const snapshots = backup.listSnapshots(backupInfo.dir || backupRoot()).filter((name) =>
      /^\d{8}-\d{6}$/.test(name)
    );
    if (!snapshots.length) return { ok: false, error: '还没有可用的备份' };
    const latest = snapshots[snapshots.length - 1];
    const result = backup.restore(backupInfo.dir || backupRoot(), dataDir, latest);
    if (result.ok) {
      // 恢复后重新载入数据模型，界面刷新后再读到的就是恢复后的书库
      store = new Store(dataDir);
      translate.attachStore(store);
      runBackup();
    }
    return result;
  });

  ipcMain.handle('articles:list', () => store.listArticles());
  ipcMain.handle('articles:get', (_e, id) => store.getArticle(id));
  ipcMain.handle('articles:create', (_e, payload) => store.createArticle(payload || {}));
  ipcMain.handle('articles:update', (_e, { id, patch }) => store.updateArticle(id, patch));
  ipcMain.handle('articles:delete', (_e, id) => {
    const article = store.getArticle(id);
    const done = store.deleteArticle(id);
    // 顺带清掉属于这篇文章的 PDF 副本
    if (done && article && article.pdfFile) {
      const file = path.join(pdfDir(), path.basename(article.pdfFile));
      try {
        fs.unlinkSync(file);
      } catch {
        /* 已经不在了 */
      }
    }
    return done;
  });

  // 阅读页要按原样渲染，把 PDF 二进制交给渲染进程
  ipcMain.handle('pdf:data', (_e, id) => {
    const article = store.getArticle(id);
    if (!article || !article.pdfFile) return null;
    const file = path.join(pdfDir(), path.basename(article.pdfFile));
    try {
      const buf = fs.readFileSync(file);
      return { data: new Uint8Array(buf), size: buf.length, name: article.source || 'article.pdf' };
    } catch (err) {
      return { error: err.message };
    }
  });

  ipcMain.handle('favorites:list', () => store.listFavorites());
  ipcMain.handle('favorites:add', (_e, fav) => store.addFavorite(fav || {}));
  ipcMain.handle('favorites:remove', (_e, id) => store.removeFavorite(id));
  ipcMain.handle('favorites:update', (_e, { id, patch }) => store.updateFavorite(id, patch));

  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:set', (_e, patch) => store.setSettings(patch || {}));

  ipcMain.handle('translate:text', async (_e, payload) => {
    try {
      return await translate.translate((payload && payload.text) || '', {
        force: Boolean(payload && payload.force),
      });
    } catch (err) {
      return { ok: false, error: err.message || '翻译失败' };
    }
  });

  ipcMain.handle('translate:ai', async (_e, payload) => {
    try {
      return await translate.aiExplain({
        term: payload.term,
        context: payload.context,
        translation: payload.translation,
        settings: store.getSettings(),
      });
    } catch (err) {
      return { ok: false, error: err.message || 'AI 解析失败' };
    }
  });

  ipcMain.handle('translate:clearCache', () => {
    store.clearTranslationCache();
    return true;
  });

  ipcMain.handle('import:pick', async () => {
    const res = await dialog.showOpenDialog(win, {
      title: '导入文章',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '文章与 PDF', extensions: ['txt', 'md', 'markdown', 'text', 'html', 'htm', 'pdf'] },
        { name: 'PDF', extensions: ['pdf'] },
        { name: '纯文本', extensions: ['txt', 'md', 'markdown', 'text'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (res.canceled) return [];
    const out = [];
    const parsingPdf = res.filePaths.some((file) => file.toLowerCase().endsWith('.pdf'));
    // Extracting a 300 page PDF takes a while; the taskbar shows a progress
    // bar so the wait is visible even though the dialog is already closed.
    if (parsingPdf) win.setProgressBar(2);
    try {
      for (const file of res.filePaths) {
        const name = path.basename(file);
        try {
          out.push(await readImport(file));
        } catch (err) {
          out.push({ name, path: file, error: err.message });
        }
      }
    } finally {
      if (parsingPdf) win.setProgressBar(-1);
    }
    return out;
  });

  ipcMain.handle('import:read', async (_e, paths) => {
    const list = Array.isArray(paths) ? paths : [];
    const out = [];
    const parsingPdf = list.some((file) => String(file).toLowerCase().endsWith('.pdf'));
    if (parsingPdf) win.setProgressBar(2);
    try {
      for (const file of list) {
        const name = path.basename(file);
        try {
          out.push(await readImport(file));
        } catch (err) {
          out.push({ name, path: file, error: err.message });
        }
      }
    } finally {
      if (parsingPdf) win.setProgressBar(-1);
    }
    return out;
  });

  ipcMain.handle('favorites:export', async (_e, { format }) => {
    const fmt = format === 'md' ? 'md' : 'csv';
    const favorites = store.listFavorites();
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const res = await dialog.showSaveDialog(win, {
      title: '导出收藏夹',
      defaultPath: path.join(app.getPath('documents'), `页边-收藏-${stamp}.${fmt}`),
      filters: [
        fmt === 'csv' ? { name: 'CSV 表格', extensions: ['csv'] } : { name: 'Markdown', extensions: ['md'] },
      ],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };

    let body = '';
    if (fmt === 'csv') {
      const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const rows = [
        ['词条', '类型', '音标', '释义', '上下文', '来源文章', '收藏时间'],
        ...favorites.map((f) => [
          f.term,
          f.kind === 'word' ? '单词' : f.kind === 'phrase' ? '短语' : '句子',
          f.phonetic,
          f.translation,
          f.context,
          f.articleTitle,
          new Date(f.createdAt).toLocaleString('zh-CN'),
        ]),
      ];
      body = '\ufeff' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
    } else {
      body = ['# 页边 · 收藏夹', '', `共 ${favorites.length} 条`, ''].join('\n');
      for (const f of favorites) {
        body += `### ${f.term}${f.phonetic ? ` /${f.phonetic}/` : ''}\n\n`;
        body += `- 类型：${f.kind === 'word' ? '单词' : f.kind === 'phrase' ? '短语' : '句子'}\n`;
        body += `- 释义：${f.translation || '—'}\n`;
        if (f.context) body += `- 上下文：${f.context}\n`;
        if (f.articleTitle) body += `- 来源：${f.articleTitle}\n`;
        body += `- 收藏于：${new Date(f.createdAt).toLocaleString('zh-CN')}\n\n`;
      }
    }

    fs.writeFileSync(res.filePath, body, 'utf8');
    return { ok: true, path: res.filePath };
  });

  ipcMain.handle('clipboard:write', (_e, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });

  ipcMain.handle('shell:open', (_e, url) => {
    if (/^https?:/i.test(String(url || ''))) shell.openExternal(url);
    return true;
  });

  ipcMain.handle('win:minimize', () => win && win.minimize());
  ipcMain.handle('win:toggleMaximize', () => {
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle('win:close', () => win && win.close());
  ipcMain.handle('win:isMaximized', () => Boolean(win && win.isMaximized()));
}

// ------------------------------------------------------------------ boot
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    store = new Store(path.join(app.getPath('userData'), 'data'));
    store.setSettings({ ...DEFAULT_SETTINGS, ...store.getSettings() });
    translate.attachStore(store);
    runBackup();
    Menu.setApplicationMenu(null);
    registerIpc();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    runBackup();
    if (process.platform !== 'darwin') app.quit();
  });
}

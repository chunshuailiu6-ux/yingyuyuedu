'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, Menu, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { Store, DEFAULT_SETTINGS } = require('./store');
const translate = require('./translate');
const { extractPdf } = require('./pdf-text');
const backup = require('./backup');
const ocr = require('./ocr');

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

// 扫描件的 OCR 结果：一篇文章一个文件，按页存词和词框
const backfilled = new Set();

/**
 * 老版本因为缺 CMap 没提出文字的 PDF（章节目录里字数是 0），打开时补一次正文。
 * 只补空着的，补失败就算了 —— 显示本来就不靠这份文字。
 */
async function backfillPdfText(articleId, file, source) {
  if (backfilled.has(articleId)) return;
  backfilled.add(articleId);
  try {
    const parsed = await extractPdf(file, { fileName: source || path.basename(file), allowEmpty: true });
    if (!parsed.paragraphs || !parsed.paragraphs.length) return;
    const article = store && store.getArticle(articleId);
    if (!article || (article.paragraphs || []).length) return;
    store.updateArticle(articleId, { paragraphs: parsed.paragraphs, pages: parsed.pages || article.pages });
  } catch {
    /* 补不出来就算了 */
  }
}
function ocrCachePath(articleId) {
  const dir = path.join(app.getPath('userData'), 'data', 'ocr');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${path.basename(String(articleId))}.json`);
}

function readOcrCache(articleId) {
  try {
    const raw = fs.readFileSync(ocrCachePath(articleId), 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeOcrCache(articleId, cache) {
  try {
    fs.writeFileSync(ocrCachePath(articleId), JSON.stringify(cache));
  } catch {
    /* 缓存写不进去不影响这次识别 */
  }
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

// 之前那版把扫描件整本转成了正文：把这类文章改回「PDF 原版面、只显示文字」
async function restoreConvertedArticles() {  let list = [];
  try {
    list = store.listArticles();
  } catch {
    return;
  }
  for (const meta of list) {
    try {
      const article = store.getArticle(meta.id);
      if (!article || !article.pdfFile || article.kind === 'pdf' || article.pages) continue;
      const file = path.join(pdfDir(), path.basename(article.pdfFile));
      if (!fs.existsSync(file)) continue;
      const parsed = await extractPdf(file, { fileName: article.title || '', allowEmpty: true });
      store.updateArticle(article.id, {
        kind: 'pdf',
        pages: parsed.pages || 0,
        paragraphs: parsed.paragraphs.length ? parsed.paragraphs : article.paragraphs,
      });
    } catch {
      // 单篇修不回来不影响别的
    }
  }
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
    // 顺带清掉属于这篇文章的 PDF 副本和 OCR 结果
    if (done && article && article.pdfFile) {
      const file = path.join(pdfDir(), path.basename(article.pdfFile));
      try {
        fs.unlinkSync(file);
      } catch {
        /* 已经不在了 */
      }
    }
    if (done) {
      try {
        fs.rmSync(ocrCachePath(id), { force: true });
      } catch {
        /* 没有就算了 */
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
      // 早先因为缺 CMap 没提出文字的 PDF（看着像扫描件），打开时补一次
      if (!(article.paragraphs || []).length) backfillPdfText(id, file, article.source || '');
      return { data: new Uint8Array(buf), size: buf.length, name: article.source || 'article.pdf' };
    } catch (err) {
      return { error: err.message };
    }
  });

  // pdf.js 解析中文 PDF 需要 CMap（字形码→文字）和标准字体文件，渲染进程按名字来取。
  // 这些文件在 asar 里，只允许取这两个目录下的文件名，别的一律不给。
  ipcMain.handle('pdf:asset', (_e, payload) => {
    const { kind, name } = payload || {};
    const dirName = kind === 'cmaps' ? 'cmaps' : kind === 'standard_fonts' ? 'standard_fonts' : null;
    if (!dirName || !name) return null;
    const base = path.basename(String(name));
    if (!/^[A-Za-z0-9_\-.]+$/.test(base)) return null;
    try {
      const pkg = require.resolve('pdfjs-dist/package.json');
      const dir = path.join(path.dirname(pkg), dirName);
      // pdf.js 传的是不带后缀的 CMap 名（GBK-EUC-H），文件其实是 .bcmap
      const candidates = base.includes('.') ? [base] : [`${base}.bcmap`, base];
      for (const candidate of candidates) {
        const file = path.join(dir, candidate);
        if (fs.existsSync(file)) return new Uint8Array(fs.readFileSync(file));
      }
      return null;
    } catch {
      return null;
    }
  });
  // 扫描件（没有文字层）按页做离线 OCR：渲染进程把这一页的位图发过来，
  // 主进程识别出词和词框，结果按文章缓存到 data/ocr/<id>.json，下次打开直接用。
  ipcMain.handle('ocr:page', async (_e, payload) => {
    const { articleId, page, image, lang, width, height } = payload || {};
    if (!articleId || typeof page !== 'number' || !image) return { error: '缺少参数' };
    const cache = readOcrCache(articleId);
    const wanted = lang || 'eng';
    const cached = cache.pages?.[page];
    // 换了识别语言就重新识别，别把英文包的结果当成中文用
    if (cached && cached.words && (cached.lang || 'eng') === wanted) return { ...cached, cached: true };
    try {
      const result = await ocr.recognize(Buffer.from(image), wanted);
      const entry = { words: result.words, width: width || 0, height: height || 0, ms: result.ms, lang: wanted };
      cache.pages = { ...(cache.pages || {}), [page]: entry };
      writeOcrCache(articleId, cache);
      return { ...entry, cached: false };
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
    // 之前那版把扫描件「整本转成正文」了，这里把它改回「PDF 原版面（只显示文字）」：
    // 还留着 PDF 文件、却已经没有页数的那种文章，重新抽一遍文字、页数归位。
    restoreConvertedArticles();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    runBackup();
    if (process.platform !== 'darwin') app.quit();
  });
}

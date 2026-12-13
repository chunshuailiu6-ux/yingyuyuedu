'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function normalizeText(input) {
  return String(input || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .trim();
}

function toParagraphs(input) {
  const text = normalizeText(input);
  if (!text) return [];
  return text
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t]+\n/g, '\n').replace(/\n/g, ' ').replace(/[ \t]{2,}/g, ' ').trim())
    .filter(Boolean);
}

function countWords(paragraphs) {
  return paragraphs.reduce((sum, p) => {
    const m = p.match(/[A-Za-z][A-Za-z'’-]*/g);
    return sum + (m ? m.length : 0);
  }, 0);
}

const DEFAULT_SETTINGS = {
  theme: 'plain',
  fontSize: 19,
  lineHeight: 1.9,
  measure: 58,
  hoverLookup: false,
  bilingual: true,
  ttsRate: 0.92,
  ocrLang: 'eng',
  ocrWidth: 2000,
  ai: {
    enabled: false,
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiKey: '',
  },
};

function articleMeta(article) {
  return {
    id: article.id,
    title: article.title,
    source: article.source || '',
    kind: article.kind === 'pdf' ? 'pdf' : 'text',
    createdAt: article.createdAt,
    updatedAt: article.updatedAt,
    lastOpenedAt: article.lastOpenedAt || 0,
    wordCount: article.wordCount || 0,
    pages: article.pages || 0,
    paragraphCount: article.paragraphs ? article.paragraphs.length : 0,
    progress: article.progress || 0,
    highlightCount: article.highlights ? article.highlights.length : 0,
    noteCount: article.highlights
      ? article.highlights.filter((h) => h.note && h.note.trim()).length
      : 0,
    excerpt: article.paragraphs && article.paragraphs[0] ? article.paragraphs[0].slice(0, 180) : '',
  };
}

class Store {
  constructor(root) {
    this.root = root;
    this.articlesDir = path.join(root, 'articles');
    this.cacheDir = path.join(root, 'cache');
    ensureDir(this.articlesDir);
    ensureDir(this.cacheDir);
    this.favoritesFile = path.join(root, 'favorites.json');
    this.settingsFile = path.join(root, 'settings.json');
    this.translateCacheFile = path.join(this.cacheDir, 'translate.json');
    this._cache = null;
  }

  // ---------- settings ----------
  getSettings() {
    const saved = readJson(this.settingsFile, {});
    const merged = {
      ...DEFAULT_SETTINGS,
      ...saved,
      ai: { ...DEFAULT_SETTINGS.ai, ...(saved.ai || {}) },
    };
    // Settings written before 1.2 have no `bilingual` key; those readers were
    // on the warm paper theme, which is no longer the default look.
    if (saved && typeof saved === 'object' && !('bilingual' in saved)) merged.theme = 'plain';
    return merged;
  }

  setSettings(patch) {
    const next = { ...this.getSettings(), ...(patch || {}) };
    if (patch && patch.ai) next.ai = { ...this.getSettings().ai, ...patch.ai };
    writeJson(this.settingsFile, next);
    return next;
  }

  // ---------- articles ----------
  listArticles() {
    ensureDir(this.articlesDir);
    const files = fs.readdirSync(this.articlesDir).filter((f) => f.endsWith('.json'));
    const metas = [];
    for (const f of files) {
      const article = readJson(path.join(this.articlesDir, f), null);
      if (article && article.id) metas.push(articleMeta(article));
    }
    metas.sort((a, b) => (b.lastOpenedAt || b.createdAt) - (a.lastOpenedAt || a.createdAt));
    return metas;
  }

  getArticle(id) {
    if (!id) return null;
    const file = path.join(this.articlesDir, `${id}.json`);
    const article = readJson(file, null);
    return article && article.id ? article : null;
  }

  saveArticle(article) {
    writeJson(path.join(this.articlesDir, `${article.id}.json`), article);
    return articleMeta(article);
  }

  createArticle({ title, text, paragraphs, source, pages, translations, kind, pdfFile }) {
    const now = Date.now();
    const paras = Array.isArray(paragraphs) && paragraphs.length ? paragraphs : toParagraphs(text);
    const clean = paras.map((p) => String(p).trim()).filter(Boolean);
    const zh = Array.isArray(translations) ? translations.slice(0, clean.length).map((t) => String(t || '').trim()) : [];
    const article = {
      id: crypto.randomUUID(),
      title: (title || '').trim() || (clean[0] ? clean[0].split(/[.!?]/)[0].slice(0, 60) : '未命名文章'),
      source: source || '',
      kind: kind === 'pdf' ? 'pdf' : 'text',
      pdfFile: kind === 'pdf' ? String(pdfFile || '') : undefined,
      pages: Number(pages) > 0 ? Number(pages) : 0,
      translations: zh.some(Boolean) ? zh : undefined,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
      paragraphs: clean,
      highlights: [],
      progress: 0,
      wordCount: countWords(clean),
    };
    this.saveArticle(article);
    return article;
  }

  updateArticle(id, patch) {
    const article = this.getArticle(id);
    if (!article) return null;
    const allowed = ['title', 'source', 'paragraphs', 'highlights', 'progress', 'lastOpenedAt', 'pages', 'translations', 'kind'];
    for (const k of allowed) {
      if (patch && Object.prototype.hasOwnProperty.call(patch, k)) article[k] = patch[k];
    }
    // 扫描件识别完会把这篇从「PDF 原文」改成「文本文章」，别的值一律不收
    if (article.kind !== 'pdf') article.kind = 'text';
    article.updatedAt = Date.now();
    if (Array.isArray(article.paragraphs)) article.wordCount = countWords(article.paragraphs);
    this.saveArticle(article);
    return article;
  }

  deleteArticle(id) {
    const file = path.join(this.articlesDir, `${id}.json`);
    try {
      fs.unlinkSync(file);
      return true;
    } catch {
      return false;
    }
  }

  // ---------- favorites ----------
  listFavorites() {
    const list = readJson(this.favoritesFile, []);
    return Array.isArray(list) ? list : [];
  }

  addFavorite(fav) {
    const list = this.listFavorites();
    const term = String(fav.term || '').trim();
    if (!term) return list;
    const key = term.toLowerCase();
    const existing = list.find((f) => String(f.term || '').trim().toLowerCase() === key);
    if (existing) return { duplicate: true, favorite: existing, list };
    const item = {
      id: crypto.randomUUID(),
      term,
      kind: fav.kind || 'word',
      translation: fav.translation || '',
      phonetic: fav.phonetic || '',
      context: fav.context || '',
      articleId: fav.articleId || '',
      articleTitle: fav.articleTitle || '',
      note: fav.note || '',
      createdAt: Date.now(),
    };
    list.unshift(item);
    writeJson(this.favoritesFile, list);
    return { duplicate: false, favorite: item, list };
  }

  removeFavorite(id) {
    const list = this.listFavorites().filter((f) => f.id !== id);
    writeJson(this.favoritesFile, list);
    return list;
  }

  updateFavorite(id, patch) {
    const list = this.listFavorites().map((f) => (f.id === id ? { ...f, ...(patch || {}) } : f));
    writeJson(this.favoritesFile, list);
    return list;
  }

  // ---------- translation cache ----------
  _loadCache() {
    if (!this._cache) this._cache = readJson(this.translateCacheFile, {});
    return this._cache;
  }

  getCachedTranslation(key) {
    const cache = this._loadCache();
    return cache[key] || null;
  }

  putCachedTranslation(key, result) {
    const cache = this._loadCache();
    cache[key] = { at: Date.now(), result };
    const keys = Object.keys(cache);
    if (keys.length > 4000) {
      keys
        .sort((a, b) => cache[a].at - cache[b].at)
        .slice(0, keys.length - 4000)
        .forEach((k) => delete cache[k]);
    }
    clearTimeout(this._cacheTimer);
    this._cacheTimer = setTimeout(() => {
      try {
        writeJson(this.translateCacheFile, cache);
      } catch {
        /* ignore */
      }
    }, 400);
    return result;
  }

  clearTranslationCache() {
    this._cache = {};
    try {
      writeJson(this.translateCacheFile, {});
    } catch {
      /* ignore */
    }
  }

  dataDir() {
    return this.root;
  }
}

module.exports = { Store, toParagraphs, countWords, articleMeta, DEFAULT_SETTINGS };

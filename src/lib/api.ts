import type { Article, NativeApi } from '../types';

declare global {
  interface Window {
    margin?: NativeApi;
  }
}

const STORAGE_KEY = 'margin:preview';

/**
 * The desktop build talks to the main process through the preload bridge.
 * A tiny in-browser fallback keeps the UI explorable in a plain browser
 * (labelled "preview mode" in the app), storing everything in localStorage.
 */
function createPreviewApi(): NativeApi {
  type Db = {
    articles: Record<string, any>;
    favorites: any[];
    settings: any;
  };

  const db = (): Db => {
    try {
      return { articles: {}, favorites: [], settings: {}, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') };
    } catch {
      return { articles: {}, favorites: [], settings: {} };
    }
  };
  const save = (next: Db) => localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  const uid = () =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `id-${Math.random().toString(36).slice(2)}`;

  const toMeta = (a: any) => ({
    id: a.id,
    title: a.title,
    source: a.source || '',
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    lastOpenedAt: a.lastOpenedAt,
    wordCount: a.wordCount,
    paragraphCount: a.paragraphs.length,
    progress: a.progress || 0,
    highlightCount: (a.highlights || []).length,
    noteCount: (a.highlights || []).filter((h: any) => h.note && h.note.trim()).length,
    excerpt: a.paragraphs[0] || '',
    pages: a.pages || 0,
  });

  const api: NativeApi = {
    info: async () => ({ version: '1.0.0-preview', dataDir: 'localStorage', platform: 'browser', isDev: true }),
    articles: {
      list: async () => Object.values(db().articles).map(toMeta).sort((a: any, b: any) => b.lastOpenedAt - a.lastOpenedAt),
      get: async (id) => db().articles[id] || null,
      create: async (payload) => {
        const now = Date.now();
        const paragraphs = (payload.paragraphs || String(payload.text || '').split(/\n{2,}/))
          .map((p: string) => p.trim())
          .filter(Boolean);
        const article: Article = {
          id: uid(),
          title: payload.title || paragraphs[0]?.slice(0, 60) || '未命名文章',
          source: payload.source || '',
          kind: payload.kind === 'pdf' ? 'pdf' : 'text',
          pdfFile: payload.pdfFile,
          pages: payload.pages || 0,
          translations: payload.translations?.some(Boolean) ? payload.translations : undefined,
          createdAt: now,
          updatedAt: now,
          lastOpenedAt: now,
          paragraphs,
          highlights: [],
          progress: 0,
          wordCount: paragraphs.join(' ').split(/\s+/).filter(Boolean).length,
        };
        const next = db();
        next.articles[article.id] = article;
        save(next);
        return article;
      },
      update: async (id, patch) => {
        const next = db();
        const current = next.articles[id];
        if (!current) return null;
        next.articles[id] = { ...current, ...patch, updatedAt: Date.now() };
        save(next);
        return next.articles[id];
      },
      remove: async (id) => {
        const next = db();
        delete next.articles[id];
        save(next);
        return true;
      },
    },
    favorites: {
      list: async () => db().favorites,
      add: async (fav) => {
        const next = db();
        const existing = next.favorites.find((f: any) => f.term.toLowerCase() === fav.term.toLowerCase());
        if (existing) return { duplicate: true, favorite: existing, list: next.favorites };
        const item = {
          id: uid(),
          createdAt: Date.now(),
          translation: '',
          phonetic: '',
          context: '',
          articleId: '',
          articleTitle: '',
          note: '',
          ...fav,
        };
        next.favorites = [item, ...next.favorites];
        save(next);
        return { duplicate: false, favorite: item, list: next.favorites };
      },
      remove: async (id) => {
        const next = db();
        next.favorites = next.favorites.filter((f: any) => f.id !== id);
        save(next);
        return next.favorites;
      },
      update: async (id, patch) => {
        const next = db();
        next.favorites = next.favorites.map((f: any) => (f.id === id ? { ...f, ...patch } : f));
        save(next);
        return next.favorites;
      },
      export: async () => ({ ok: false, canceled: true }),
    },
    settings: {
      get: async () => db().settings,
      set: async (patch) => {
        const next = db();
        next.settings = { ...next.settings, ...patch, ai: { ...(next.settings.ai || {}), ...(patch.ai || {}) } };
        save(next);
        return next.settings;
      },
    },
    translate: async () => ({
      ok: false,
      error: '浏览器预览模式无法访问翻译服务，请使用桌面版（pnpm start）。',
    }),
    aiExplain: async () => ({ ok: false, error: '浏览器预览模式不可用。' }),
    clearCache: async () => true,
    importFiles: async () => [],
    readDropped: async () => [],
    pdfData: async () => null,
    pdfAsset: async () => null,
    ocrPage: async () => ({ error: '浏览器预览模式不能识别扫描件' }),
    pathForFile: () => '',
    openBackup: async () => '',
    backupNow: async () => ({ dir: '', snapshots: 0, latest: '', created: null }),
    restoreBackup: async () => ({ ok: false, error: '浏览器预览模式没有备份' }),
    exportFavorites: async () => ({ ok: false, canceled: true }),
    copy: async (text) => {
      await navigator.clipboard?.writeText(text);
      return true;
    },
    openExternal: async (url) => {
      window.open(url, '_blank', 'noopener');
      return true;
    },
    win: {
      minimize: async () => undefined,
      toggleMaximize: async () => false,
      close: async () => undefined,
      isMaximized: async () => false,
      onMaximized: () => () => undefined,
    },
  };
  return api;
}

export const native = typeof window !== 'undefined' && window.margin ? window.margin : null;
export const api: NativeApi = native || createPreviewApi();
export const isPreview = !native;

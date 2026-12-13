import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppInfo,
  Article,
  ArticleMeta,
  Favorite,
  FavoriteDraft,
  ImportedFile,
  Settings,
  TranslationResult,
} from './types';
import { api, isPreview } from './lib/api';
import { DEFAULT_SETTINGS } from './lib/defaults';
import { SAMPLE_TEXT, SAMPLE_TITLE } from './lib/sample';
import { splitParagraphs, fileToParagraphs } from './lib/text';
import { pairBilingual } from './lib/sentences';
import { translateText, clearMemoryCache } from './lib/translateClient';
import { TitleBar } from './components/TitleBar';
import { Rail, type ViewName } from './components/Rail';
import { Library } from './components/Library';
import { Reader } from './components/Reader';
import { PdfReader } from './components/PdfReader';
import { Inspector, type Lookup } from './components/Inspector';
import { FavoritesView } from './components/FavoritesView';
import { NotesView } from './components/NotesView';
import { SettingsView } from './components/SettingsView';
import { ImportDialog } from './components/ImportDialog';
import { ToastStack, type ToastItem } from './components/Toast';

type View = { name: Exclude<ViewName, 'reader'> } | { name: 'reader'; id: string };

const metaOf = (article: Article): ArticleMeta => ({
  id: article.id,
  title: article.title,
  source: article.source || '',
  createdAt: article.createdAt,
  updatedAt: article.updatedAt,
  lastOpenedAt: article.lastOpenedAt || 0,
  wordCount: article.wordCount || 0,
  paragraphCount: article.paragraphs.length,
  progress: article.progress || 0,
  highlightCount: article.highlights.length,
  noteCount: article.highlights.filter((h) => h.note && h.note.trim()).length,
  excerpt: article.paragraphs[0] || '',
});

const TITLES: Record<ViewName, string> = {
  library: '书架',
  favorites: '收藏夹',
  notes: '笔记',
  settings: '设置',
  reader: '阅读',
};

export default function App() {
  const [booted, setBooted] = useState(false);
  const [articles, setArticles] = useState<ArticleMeta[]>([]);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [view, setView] = useState<View>({ name: 'library' });
  const [current, setCurrent] = useState<Article | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [tab, setTab] = useState<'trans' | 'favs' | 'notes'>('trans');
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [focusHl, setFocusHl] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<'paste' | 'file'>('paste');
  const [collapsed, setCollapsed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [maximized, setMaximized] = useState(false);

  // 最大化阅读时把左侧导航收起来，整屏都留给正文
  useEffect(() => {
    api.win
      .isMaximized()
      .then(setMaximized)
      .catch(() => undefined);
    return api.win.onMaximized(setMaximized);
  }, []);

  const toastId = useRef(0);
  const dragDepth = useRef(0);
  const lookupToken = useRef(0);
  const currentIdRef = useRef<string | null>(null);

  useEffect(() => {
    currentIdRef.current = current?.id ?? null;
  }, [current]);

  const pushToast = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    const id = (toastId.current += 1);
    setToasts((prev) => [...prev.slice(-2), { id, message, kind }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 2800);
  }, []);

  const refreshArticles = useCallback(async () => {
    const list = await api.articles.list();
    setArticles(list);
  }, []);

  const updateMeta = useCallback((article: Article) => {
    setArticles((prev) => prev.map((meta) => (meta.id === article.id ? metaOf(article) : meta)));
  }, []);

  const openImport = useCallback((tabName: 'paste' | 'file') => {
    setImportTab(tabName);
    setImportOpen(true);
  }, []);

  // ------------------------------------------------------------ boot
  useEffect(() => {
    (async () => {
      try {
        const [list, favs, saved, appInfo] = await Promise.all([
          api.articles.list(),
          api.favorites.list(),
          api.settings.get(),
          api.info(),
        ]);
        setArticles(list);
        setFavorites(favs);
        setInfo(appInfo);
        const merged: Settings = {
          ...DEFAULT_SETTINGS,
          ...(saved || {}),
          ai: { ...DEFAULT_SETTINGS.ai, ...((saved && saved.ai) || {}) },
        };
        // 1.2.7 起正文改成紧凑排版：老设置里的字号/行高/栏宽一次性迁移过来，
        // 之后用户自己调过的值仍然生效。
        // 1.3.2 起默认改成「上下滚动」单栏（同每日英语听力），两栏翻页变成可选项。
        if (!localStorage.getItem('margin:typography-3')) {
          merged.fontSize = DEFAULT_SETTINGS.fontSize;
          merged.lineHeight = DEFAULT_SETTINGS.lineHeight;
          merged.measure = DEFAULT_SETTINGS.measure;
          merged.layout = DEFAULT_SETTINGS.layout;
          localStorage.setItem('margin:typography-3', '1');
          void api.settings
            .set({
              fontSize: merged.fontSize,
              lineHeight: merged.lineHeight,
              measure: merged.measure,
              layout: merged.layout,
            })
            .catch(() => undefined);
        }
        setSettings(merged);

        if (!list.length && !localStorage.getItem('margin:seeded')) {
          await api.articles.create({
            title: SAMPLE_TITLE,
            paragraphs: splitParagraphs(SAMPLE_TEXT),
            source: '示例文章',
          });
          setArticles(await api.articles.list());
        }
        localStorage.setItem('margin:seeded', '1');
      } catch (err) {
        pushToast(`读取本地数据失败：${(err as Error).message}`, 'error');
      } finally {
        setBooted(true);
      }
    })();
  }, [pushToast]);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        openImport('file');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openImport]);

  // ------------------------------------------------------------ article ops
  const patchCurrent = useCallback(
    (patch: Partial<Article>) => {
      setCurrent((prev) => (prev ? { ...prev, ...patch } : prev));
      const id = currentIdRef.current;
      if (!id) return;
      api.articles
        .update(id, patch)
        .then((saved) => {
          if (saved) updateMeta(saved);
        })
        .catch(() => undefined);
    },
    [updateMeta]
  );

  const openArticle = useCallback(
    async (id: string, options?: { highlightId?: string; tab?: 'trans' | 'favs' | 'notes' }) => {
      const article = await api.articles.get(id);
      if (!article) {
        pushToast('这篇文章已经不在了', 'error');
        await refreshArticles();
        return;
      }
      setCurrent(article);
      setView({ name: 'reader', id });
      setFocusHl(options?.highlightId || null);
      if (options?.tab) {
        setTab(options.tab);
        setInspectorOpen(true);
      }
      if (options?.highlightId) {
        setTab('notes');
        setInspectorOpen(true);
      }
      api.articles
        .update(id, { lastOpenedAt: Date.now() })
        .then((saved) => saved && updateMeta(saved))
        .catch(() => undefined);
    },
    [pushToast, refreshArticles, updateMeta]
  );

  const deleteArticle = useCallback(
    async (id: string) => {
      if (!window.confirm('删除这篇文章？它的高亮和笔记会一起删除。')) return;
      await api.articles.remove(id);
      if (view.name === 'reader' && view.id === id) {
        setCurrent(null);
        setView({ name: 'library' });
      }
      await refreshArticles();
      pushToast('已删除文章');
    },
    [pushToast, refreshArticles, view]
  );

  const createSample = useCallback(async () => {
    const article = await api.articles.create({
      title: SAMPLE_TITLE,
      paragraphs: splitParagraphs(SAMPLE_TEXT),
      source: '示例文章',
    });
    await refreshArticles();
    await openArticle(article.id);
    pushToast('示例文章已就位');
  }, [openArticle, pushToast, refreshArticles]);

  // ------------------------------------------------------------ favorites
  const favoriteTerms = useMemo(
    () => new Set(favorites.map((f) => f.term.trim().toLowerCase())),
    [favorites]
  );

  const toggleFavorite = useCallback(
    async (draft: FavoriteDraft) => {
      const key = draft.term.trim().toLowerCase();
      const existing = favorites.find((f) => f.term.trim().toLowerCase() === key);
      if (existing) {
        const list = await api.favorites.remove(existing.id);
        setFavorites(list);
        pushToast(`已取消收藏「${draft.term}」`);
        return;
      }
      const res = await api.favorites.add(draft);
      setFavorites(res.list);
      pushToast(res.duplicate ? `「${draft.term}」已经在收藏夹里了` : `已收藏「${draft.term}」`);
    },
    [favorites, pushToast]
  );

  const removeFavorite = useCallback(
    async (id: string) => {
      const list = await api.favorites.remove(id);
      setFavorites(list);
      pushToast('已移除');
    },
    [pushToast]
  );

  const exportFavorites = useCallback(
    async (format: 'csv' | 'md') => {
      const res = await api.exportFavorites(format);
      if (res.ok) pushToast(`已导出到 ${res.path}`);
      else if (!res.canceled) pushToast('导出失败，请重试', 'error');
    },
    [pushToast]
  );

  // ------------------------------------------------------------ translation
  const doLookup = useCallback(async (text: string, context = '', preloaded?: TranslationResult) => {
    setInspectorOpen(true);
    setTab('trans');
    if (preloaded) {
      setLookup({ query: text, context, status: 'ok', result: preloaded });
      return;
    }
    const token = (lookupToken.current += 1);
    setLookup({ query: text, context, status: 'loading' });
    try {
      const result = await translateText(text);
      if (token !== lookupToken.current) return;
      setLookup({ query: text, context, status: 'ok', result });
    } catch (err) {
      if (token !== lookupToken.current) return;
      setLookup({ query: text, context, status: 'error', error: (err as Error).message });
    }
  }, []);

  const retryLookup = useCallback(async () => {
    if (!lookup) return;
    const token = (lookupToken.current += 1);
    setLookup({ ...lookup, status: 'loading' });
    try {
      const result = await translateText(lookup.query, true);
      if (token !== lookupToken.current) return;
      setLookup({ ...lookup, status: 'ok', result, error: undefined });
    } catch (err) {
      if (token !== lookupToken.current) return;
      setLookup({ ...lookup, status: 'error', error: (err as Error).message });
    }
  }, [lookup]);

  // ------------------------------------------------------------ settings
  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next: Settings = {
        ...prev,
        ...patch,
        ai: { ...prev.ai, ...((patch && patch.ai) || {}) },
      };
      api.settings.set(next).catch(() => undefined);
      return next;
    });
  }, []);

  const clearCache = useCallback(async () => {
    await api.clearCache();
    clearMemoryCache();
    pushToast('翻译缓存已清空');
  }, [pushToast]);

  const restoreFromBackup = useCallback(async () => {
    const ok = window.confirm(
      '用最近一份备份覆盖当前书架？\n\n覆盖前会把现在的数据另存一份（before-restore），所以这一步可以反悔。'
    );
    if (!ok) return;
    const result = await api.restoreBackup();
    if (!result.ok) {
      pushToast(result.error || '恢复失败', 'error');
      return;
    }
    await refreshArticles();
    setView({ name: 'library' });
    setCurrent(null);
    pushToast(`已恢复 ${result.articles ?? 0} 篇文章（备份 ${result.snapshot}）`);
  }, [pushToast, refreshArticles]);

  // ------------------------------------------------------------ import
  const handleImportFiles = useCallback(
    async (files: ImportedFile[]) => {
      let count = 0;
      let lastId = '';
      let pdfPages = 0;
      for (const file of files) {
        // PDF 按原样显示，扫描件没有文字也能导入
        const allowEmpty = file.kind === 'pdf';
        if (file.error || (!file.text && !(file.paragraphs && file.paragraphs.length) && !allowEmpty)) {
          pushToast(`${file.name}：${file.error || '读取失败'}`, 'error');
          continue;
        }
        const { title, paragraphs, translations } = fileToParagraphs(file, { raw: file.kind === 'pdf' });
        if (!paragraphs.length && !allowEmpty) {
          pushToast(`${file.name}：没有找到文本内容`, 'error');
          continue;
        }
        const article = await api.articles.create({
          title,
          paragraphs,
          translations,
          source: file.name,
          pages: file.pages,
          kind: file.kind,
          pdfFile: file.pdfFile,
        });
        if (file.pages) pdfPages = file.pages;
        count += 1;
        lastId = article.id;
      }
      await refreshArticles();
      if (count === 1 && lastId) {
        await openArticle(lastId);
        pushToast(pdfPages ? `已导入 PDF（${pdfPages} 页）` : '导入成功');
      } else if (count > 0) {
        pushToast(`已导入 ${count} 篇文章`);
      }
    },
    [openArticle, pushToast, refreshArticles]
  );

  const pickFiles = useCallback(async () => {
    const files = await api.importFiles();
    setImportOpen(false);
    if (files.length) await handleImportFiles(files);
  }, [handleImportFiles]);

  const createFromText = useCallback(
    async (title: string, text: string) => {
      const paragraphs = splitParagraphs(text);
      if (!paragraphs.length) {
        pushToast('正文是空的', 'error');
        return;
      }
      const paired = pairBilingual(paragraphs);
      const article = await api.articles.create({
        title: title.trim() || paragraphs[0].split(/[.!?]/)[0].slice(0, 60),
        paragraphs: paired.paragraphs,
        translations: paired.translations,
        source: '手动粘贴',
      });
      setImportOpen(false);
      await refreshArticles();
      await openArticle(article.id);
      pushToast('已加入书架');
    },
    [openArticle, pushToast, refreshArticles]
  );

  const importDropped = useCallback(
    async (fileList: File[]) => {
      if (!fileList.length) return;
      const paths = fileList.map((file) => api.pathForFile(file)).filter(Boolean);
      let imported: ImportedFile[] = [];
      if (paths.length === fileList.length) {
        imported = await api.readDropped(paths);
      } else {
        imported = await Promise.all(
          fileList.map(async (file) => {
            const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
            if (ext === '.pdf') {
              return {
                name: file.name,
                path: '',
                ext,
                error: '无法读取这个 PDF，请改用「导入文章」选择文件',
              };
            }
            return {
              name: file.name,
              path: '',
              ext,
              text: await file.text(),
            };
          })
        );
      }
      await handleImportFiles(imported);
    },
    [handleImportFiles]
  );

  // ------------------------------------------------------------ drag & drop
  const onDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    dragDepth.current += 1;
    setDragging(true);
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    await importDropped(files);
  };

  // ------------------------------------------------------------ render
  if (!booted) {
    return (
      <div className="boot">
        <div className="boot-mark">
          <span>M</span>
        </div>
        <div className="boot-text">
          <b>Margin</b>
          <span>页边 · 正在打开你的书架</span>
        </div>
      </div>
    );
  }

  const isReader = view.name === 'reader' && current;

  return (
    <div
      className="app"
      onDragEnter={onDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <TitleBar label={TITLES[view.name]} />
      {isPreview && (
        <div className="preview-banner">
          浏览器预览模式：翻译、文件导入与本地保存不可用，请用桌面应用运行（pnpm start）。
        </div>
      )}
      <div className="shell">
        {!(isReader && maximized) && (
          <Rail
            view={view.name}
            articles={articles}
            favorites={favorites}
            collapsed={collapsed}
            onToggleCollapsed={() => setCollapsed((v) => !v)}
            onNavigate={(name) => {
              if (name === 'reader') return;
              setView({ name });
            }}
            onOpenArticle={(id) => openArticle(id)}
            onImport={() => openImport('file')}
          />
        )}

        <div className="stage">
          {view.name === 'library' && (
            <Library
              articles={articles}
              favorites={favorites}
              onOpen={(id) => openArticle(id)}
              onDelete={deleteArticle}
              onImport={() => openImport('file')}
              onPaste={() => openImport('paste')}
              onCreateSample={createSample}
              onOpenFavorites={() => setView({ name: 'favorites' })}
            />
          )}

          {view.name === 'favorites' && (
            <FavoritesView
              favorites={favorites}
              ttsRate={settings.ttsRate}
              onOpenSource={(id) => openArticle(id, { tab: 'favs' })}
              onRemove={removeFavorite}
              onExport={exportFavorites}
              toast={pushToast}
            />
          )}

          {view.name === 'notes' && (
            <NotesView
              articles={articles}
              onOpen={(id, highlightId) =>
                openArticle(id, { highlightId, tab: highlightId ? 'notes' : undefined })
              }
            />
          )}

          {view.name === 'settings' && (
            <SettingsView
              settings={settings}
              info={info}
              onChange={updateSettings}
              onClearCache={clearCache}
              onExport={exportFavorites}
              onOpenBackup={() => api.openBackup()}
              onRestoreBackup={restoreFromBackup}
            />
          )}

          {isReader && current && (
            <div className={inspectorOpen ? 'reader-wrap has-inspector' : 'reader-wrap'}>
              {current.kind === 'pdf' ? (
                <PdfReader
                  article={current}
                  settings={settings}
                  favoriteTerms={favoriteTerms}
                  inspectorOpen={inspectorOpen}
                  onBack={() => {
                    setView({ name: 'library' });
                    refreshArticles();
                  }}
                  onPatch={patchCurrent}
                  onLookup={doLookup}
                  onToggleFavorite={toggleFavorite}
                  onToggleInspector={(target) => {
                    if (target) {
                      setTab(target);
                      setInspectorOpen(true);
                    } else {
                      setInspectorOpen((v) => !v);
                    }
                  }}
                  onSettingsChange={updateSettings}
                  toast={pushToast}
                />
              ) : (
                <Reader
                  article={current}
                  settings={settings}
                  favoriteTerms={favoriteTerms}
                  focusHighlightId={focusHl}
                  inspectorOpen={inspectorOpen}
                  onBack={() => {
                    setView({ name: 'library' });
                    refreshArticles();
                  }}
                  onPatch={patchCurrent}
                  onLookup={doLookup}
                  onToggleFavorite={toggleFavorite}
                  onToggleInspector={(target) => {
                    if (target) {
                      setTab(target);
                      setInspectorOpen(true);
                    } else {
                      setInspectorOpen((v) => !v);
                    }
                  }}
                  onSettingsChange={updateSettings}
                  toast={pushToast}
                  onReimport={pickFiles}
                />
              )}
              {inspectorOpen && (
                <Inspector
                  tab={tab}
                  onTab={setTab}
                  onClose={() => setInspectorOpen(false)}
                  lookup={lookup}
                  favorites={favorites}
                  article={current}
                  settings={settings}
                  isFavorite={(term) => favoriteTerms.has(term.trim().toLowerCase())}
                  onToggleFavorite={toggleFavorite}
                  onRemoveFavorite={removeFavorite}
                  onOpenSource={(id) => openArticle(id, { tab: 'favs' })}
                  onJumpToHighlight={(id) => {
                    setFocusHl(null);
                    window.setTimeout(() => setFocusHl(id), 60);
                  }}
                  onDeleteHighlight={(id) => {
                    patchCurrent({ highlights: current.highlights.filter((h) => h.id !== id) });
                  }}
                  onRetry={retryLookup}
                  onOpenSettings={() => setView({ name: 'settings' })}
                  toast={pushToast}
                />
              )}
            </div>
          )}
        </div>
      </div>

      <ImportDialog
        open={importOpen}
        initialTab={importTab}
        onClose={() => setImportOpen(false)}
        onCreateText={createFromText}
        onPickFiles={pickFiles}
      />

      {dragging && (
        <div className="drop-overlay">
          <div className="drop-overlay-inner">松手，把文章放上书架</div>
        </div>
      )}

      <ToastStack items={toasts} />
    </div>
  );
}

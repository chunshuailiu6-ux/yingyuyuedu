import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Article, FavoriteDraft, HlRect, Highlight, HighlightColor, Settings, TranslationResult } from '../types';
import { api } from '../lib/api';
import { openPdf, measureTextLayer, type PageTextBox, type PdfDoc, type PdfPage } from '../lib/pdf';
import { speak } from '../lib/speech';
import { Popover, anchorFromRect, type Anchor } from './Popover';
import { WordCard } from './WordCard';
import {
  IconArrowLeft,
  IconCopy,
  IconLayers,
  IconMoon,
  IconPencil,
  IconStar,
  IconSun,
  IconTrash,
  IconType,
  IconVolume,
} from '../icons';

const COLORS: HighlightColor[] = ['ochre', 'sage', 'sky', 'rose'];
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;

interface Props {
  article: Article;
  settings: Settings;
  favoriteTerms: Set<string>;
  inspectorOpen: boolean;
  onBack: () => void;
  onPatch: (patch: Partial<Article>) => void;
  onLookup: (text: string, context?: string, preloaded?: TranslationResult) => void;
  onToggleFavorite: (draft: FavoriteDraft) => void;
  onToggleInspector: (tab?: 'trans' | 'favs' | 'notes') => void;
  onSettingsChange: (patch: Partial<Settings>) => void;
  toast: (message: string, kind?: 'info' | 'error') => void;
}

interface RenderedPage {
  index: number;
  page: PdfPage;
  width: number;
  height: number;
}

interface SelectionState {
  anchor: Anchor;
  text: string;
  context: string;
  page: number;
  rects: HlRect[];
}

interface WordState {
  anchor: Anchor;
  term: string;
  context: string;
}

/** 页面坐标（0~1）↔ 屏幕坐标；矩形上下收一点，让底色贴着字而不是行框 */
function rectToFraction(rect: DOMRect, pageRect: DOMRect): HlRect {
  const y = rect.top - pageRect.top + rect.height * 0.16;
  return {
    x: (rect.left - pageRect.left) / pageRect.width,
    y: y / pageRect.height,
    w: rect.width / pageRect.width,
    h: (rect.height * 0.72) / pageRect.height,
  };
}

function pageOfNode(node: Node | null): HTMLElement | null {
  if (!node) return null;
  const el = node.nodeType === 1 ? (node as HTMLElement) : node.parentElement;
  return el ? el.closest<HTMLElement>('.pdf-page') : null;
}

/** 选区里「单词」的上下文：同一文字层里前后各截一段 */
function contextAround(text: string, start: number, end: number): string {
  const from = Math.max(0, start - 60);
  const to = Math.min(text.length, end + 60);
  return text.slice(from, to).replace(/\s+/g, ' ').trim();
}

export function PdfReader({
  article,
  settings,
  favoriteTerms,
  inspectorOpen,
  onBack,
  onPatch,
  onLookup,
  onToggleFavorite,
  onToggleInspector,
  onSettingsChange,
  toast,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [pages, setPages] = useState<RenderedPage[]>([]);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [current, setCurrent] = useState(1);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [toolbar, setToolbar] = useState<SelectionState | null>(null);
  const [wordCard, setWordCard] = useState<WordState | null>(null);
  const [hlPop, setHlPop] = useState<{ anchor: Anchor; id: string } | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [prefs, setPrefs] = useState<Anchor | null>(null);
  const renderedRef = useRef<Set<number>>(new Set());
  const canvasRefs = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const textRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const highlightsByPage = useMemo(() => {
    const map = new Map<number, Highlight[]>();
    for (const hl of article.highlights) {
      if (typeof hl.page !== 'number' || !hl.rects?.length) continue;
      const list = map.get(hl.page) || [];
      list.push(hl);
      map.set(hl.page, list);
    }
    return map;
  }, [article.highlights]);

  const activeHl = hlPop ? article.highlights.find((h) => h.id === hlPop.id) || null : null;

  // 载入 PDF 原件
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    renderedRef.current.clear();
    canvasRefs.current.clear();
    textRefs.current.clear();
    (async () => {
      try {
        const payload = await api.pdfData(article.id);
        if (!alive) return;
        if (!payload || !payload.data) {
          setError(payload?.error || '这份 PDF 原件不在了，重新导入一次就能按原样显示');
          setLoading(false);
          return;
        }
        const bytes = payload.data instanceof Uint8Array ? payload.data : new Uint8Array(payload.data as ArrayBufferLike);
        const loaded = await openPdf(bytes);
        if (!alive) return;
        const list: RenderedPage[] = [];
        for (let i = 1; i <= loaded.numPages; i += 1) {
          const page = await loaded.getPage(i);
          const vp = page.getViewport({ scale: 1 });
          list.push({ index: i - 1, page, width: vp.width, height: vp.height });
        }
        setDoc(loaded);
        setPages(list);
        setLoading(false);
      } catch (err) {
        if (!alive) return;
        setError(`打不开这份 PDF：${(err as Error).message}`);
        setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [article.id]);

  // 可用宽度：从阅读区自己量，避免被页面内容撑大（那会形成正反馈）
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // 所有页面共用一个缩放系数：先按宽度铺满，再乘用户缩放
  const scale = useMemo(() => {
    if (!pages.length || !width) return 0;
    const fit = Math.min(4, Math.max(0.2, (width - 96) / pages[0].width));
    return fit * zoom;
  }, [pages, width, zoom]);

  // 渲染单页：canvas + 透明文字层
  const renderPage = useCallback(
    async (entry: RenderedPage) => {
      if (renderedRef.current.has(entry.index)) return;
      renderedRef.current.add(entry.index);
      const canvas = canvasRefs.current.get(entry.index);
      const layer = textRefs.current.get(entry.index);
      if (!canvas || !layer) return;
      const viewport = entry.page.getViewport({ scale });
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      canvas.width = Math.round(viewport.width * dpr);
      canvas.height = Math.round(viewport.height * dpr);
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      await entry.page.render({ canvasContext: ctx, viewport, transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0] }).promise;
      const boxes = await measureTextLayer(entry.page, viewport);
      layer.style.width = `${viewport.width}px`;
      layer.style.height = `${viewport.height}px`;
      layer.replaceChildren(
        ...boxes.map((box: PageTextBox) => {
          const span = document.createElement('span');
          span.textContent = box.str;
          span.style.left = `${box.left}px`;
          span.style.top = `${box.top}px`;
          span.style.fontSize = `${box.fontSize}px`;
          span.style.fontFamily = 'sans-serif';
          span.style.height = `${box.height}px`;
          return span;
        })
      );
      // 让文字层里每个 span 的宽度尽量贴合原文字（横向缩放到目标宽度）
      const spans = layer.querySelectorAll('span');
      spans.forEach((span, i) => {
        const box = boxes[i];
        if (!box) return;
        const natural = span.getBoundingClientRect().width;
        if (natural > 0 && Math.abs(natural - box.width) > 0.5) {
          span.style.transform = `scaleX(${box.width / natural})`;
        }
      });
    },
    [scale]
  );

  // 缩放或窗口变化时清掉缓存重画，并用 IntersectionObserver 只渲染附近的页
  useEffect(() => {
    if (!pages.length || !scale) return;
    const el = scrollRef.current;
    if (!el) return;
    renderedRef.current.clear();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const index = Number((entry.target as HTMLElement).dataset.page);
          const found = pages[index];
          if (found) void renderPage(found);
        }
      },
      { root: el, rootMargin: '900px 0px' }
    );
    el.querySelectorAll('.pdf-page').forEach((node) => io.observe(node));
    return () => io.disconnect();
  }, [pages, scale, renderPage]);

  // 缩放：Ctrl + 滚轮
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let last = 0;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const now = Date.now();
      if (now - last < 90) return; // 一次滚轮会连发多个事件，节流一下
      last = now;
      setZoom((prev) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((prev + (event.deltaY < 0 ? 0.1 : -0.1)).toFixed(2)))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    const ratio = max > 0 ? el.scrollTop / max : 1;
    const pageNodes = el.querySelectorAll<HTMLElement>('.pdf-page');
    let visible = 1;
    for (const node of pageNodes) {
      const rect = node.getBoundingClientRect();
      const host = el.getBoundingClientRect();
      if (rect.bottom > host.top + host.height * 0.35) {
        visible = Number(node.dataset.page) + 1;
        break;
      }
    }
    setCurrent(visible);
    const rounded = Math.min(1, Math.max(0, Number(ratio.toFixed(4))));
    if (Math.abs(rounded - (article.progress || 0)) > 0.004) onPatch({ progress: rounded });
  };

  // 选中文字 → 工具栏（高亮 / 翻译 / 收藏 / 笔记 / 复制 / 朗读）
  const handleMouseUp = (event: React.MouseEvent) => {
    const selection = window.getSelection();
    const text = selection?.toString().replace(/\s+/g, ' ').trim();
    if (!selection || !text || !selection.rangeCount) {
      setToolbar(null);
      return;
    }
    const range = selection.getRangeAt(0);
    const pageEl = pageOfNode(range.startContainer) || pageOfNode(range.endContainer);
    if (!pageEl) {
      setToolbar(null);
      return;
    }
    const pageRect = pageEl.getBoundingClientRect();
    const rects: HlRect[] = [];
    let anchorRect: DOMRect | null = null;
    for (const clientRect of Array.from(range.getClientRects())) {
      if (clientRect.width < 1 || clientRect.height < 1) continue;
      // 只保留落在这张页面里的矩形
      if (clientRect.bottom < pageRect.top || clientRect.top > pageRect.bottom) continue;
      if (clientRect.right < pageRect.left || clientRect.left > pageRect.right) continue;
      rects.push(rectToFraction(clientRect, pageRect));
      if (!anchorRect) anchorRect = clientRect;
    }
    if (!rects.length || !anchorRect) {
      setToolbar(null);
      return;
    }
    const node = range.startContainer;
    const full = pageEl.querySelector<HTMLElement>('.pdf-text')?.textContent || '';
    const at = full.indexOf(text);
    setToolbar({
      anchor: anchorFromRect(anchorRect),
      text,
      context: at >= 0 ? contextAround(full, at, at + text.length) : text,
      page: Number(pageEl.dataset.page),
      rects,
    });
    setHlPop(null);
    setWordCard(null);
    void event;
  };

  // 双击选词 → 词卡
  const handleDoubleClick = (event: React.MouseEvent) => {
    const selection = window.getSelection();
    const term = selection?.toString().trim();
    if (!term || term.length > 40) return;
    const rect = selection?.getRangeAt(0).getBoundingClientRect();
    if (!rect) return;
    const pageEl = pageOfNode(selection?.anchorNode || null);
    const full = pageEl?.querySelector<HTMLElement>('.pdf-text')?.textContent || '';
    const at = full.indexOf(term);
    setWordCard({
      anchor: anchorFromRect(rect),
      term,
      context: at >= 0 ? contextAround(full, at, at + term.length) : term,
    });
    setToolbar(null);
    void event;
  };

  const makeHighlight = (color: HighlightColor, note = '') => {
    if (!toolbar) return;
    const created: Highlight = {
      id: `hl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      pi: toolbar.page,
      start: 0,
      end: 0,
      color,
      text: toolbar.text,
      note: note || undefined,
      createdAt: Date.now(),
      page: toolbar.page,
      rects: toolbar.rects,
    };
    onPatch({ highlights: [...article.highlights, created] });
    setToolbar(null);
    window.getSelection()?.removeAllRanges();
    toast('已高亮');
  };

  const updateHighlight = (id: string, patch: Partial<Highlight>) => {
    onPatch({ highlights: article.highlights.map((h) => (h.id === id ? { ...h, ...patch } : h)) });
  };

  const removeHighlight = (id: string) => {
    onPatch({ highlights: article.highlights.filter((h) => h.id !== id) });
    setHlPop(null);
    toast('已删除高亮');
  };

  useEffect(() => {
    setNoteDraft((activeHl?.note || '').trim());
  }, [activeHl?.id]);

  const favorite = async (term: string, context: string) => {
    onToggleFavorite({
      term,
      kind: term.includes(' ') ? 'phrase' : 'word',
      translation: '',
      context,
      articleId: article.id,
      articleTitle: article.title,
    });
  };

  const progress = article.progress || 0;

  return (
    <div className="reader pdf-reader" ref={rootRef} data-zoom={zoom} data-scale={scale || 0} data-width={width}>
      <div className="reader-top">
        <button className="icon-btn" onClick={onBack} title="返回书架">
          <IconArrowLeft size={18} />
        </button>
        <div className="reader-head">
          <div className="reader-title">{article.title}</div>
          <div className="reader-sub">
            <span>{Math.round(progress * 100)}%</span>
            <span>·</span>
            <span>
              第 {current} / {pages.length || article.pages || 0} 页
            </span>
            {article.wordCount ? (
              <>
                <span>·</span>
                <span>{article.wordCount} 词</span>
              </>
            ) : null}
            <span>·</span>
            <span>PDF 原文</span>
          </div>
        </div>
        <div className="reader-tools">
          <button
            className="icon-btn"
            title="缩放"
            onClick={(e) => setPrefs((prev) => (prev ? null : anchorFromRect((e.currentTarget as HTMLElement).getBoundingClientRect())))}
          >
            <IconType size={17} />
          </button>
          <button
            className="icon-btn"
            title={settings.theme === 'night' ? '日间模式' : '夜间模式'}
            onClick={() => onSettingsChange({ theme: settings.theme === 'night' ? 'plain' : 'night' })}
          >
            {settings.theme === 'night' ? <IconSun size={17} /> : <IconMoon size={16} />}
          </button>
          <div className="tool-divider" />
          <button
            className={`icon-btn ${inspectorOpen ? 'is-active' : ''}`}
            title="翻译 / 收藏 / 笔记面板"
            onClick={() => onToggleInspector()}
          >
            <IconLayers size={17} />
          </button>
        </div>
        <div className="reader-progress" style={{ width: `${Math.round(progress * 100)}%` }} />
      </div>

      <div className="reader-scroll pdf-scroll" ref={scrollRef} onScroll={handleScroll} onMouseUp={handleMouseUp} onDoubleClick={handleDoubleClick}>
        {loading ? <div className="pdf-loading">正在打开 PDF…</div> : null}
        {error ? (
          <div className="pdf-error">
            <h3>打不开这份 PDF</h3>
            <p>{error}</p>
          </div>
        ) : null}
        <div className="pdf-stack">
          {pages.map((entry) => {
            const width = entry.width * scale;
            const height = entry.height * scale;
            const marks = highlightsByPage.get(entry.index) || [];
            return (
              <div
                className="pdf-page"
                key={entry.index}
                data-page={entry.index}
                style={{ width, height }}
              >
                <canvas
                  ref={(node) => {
                    if (node) canvasRefs.current.set(entry.index, node);
                    else canvasRefs.current.delete(entry.index);
                  }}
                />
                <div
                  className="pdf-text"
                  ref={(node) => {
                    if (node) textRefs.current.set(entry.index, node);
                    else textRefs.current.delete(entry.index);
                  }}
                />
                <div className="pdf-hl-layer">
                  {marks.map((hl) =>
                    (hl.rects || []).map((rect, i) => (
                      <div
                        key={`${hl.id}-${i}`}
                        className={`hl pdf-hl hl-${hl.color}`}
                        style={{
                          left: `${rect.x * 100}%`,
                          top: `${rect.y * 100}%`,
                          width: `${rect.w * 100}%`,
                          height: `${rect.h * 100}%`,
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setHlPop({ anchor: anchorFromRect((e.currentTarget as HTMLElement).getBoundingClientRect()), id: hl.id });
                          setToolbar(null);
                          setWordCard(null);
                        }}
                      />
                    ))
                  )}
                </div>
                <div className="pdf-page-num">{entry.index + 1}</div>
              </div>
            );
          })}
        </div>
      </div>

      {prefs ? (
        <Popover anchor={prefs} className="prefs-pop">
          <div className="prefs-panel">
            <div className="pref-row">
              <span>缩放</span>
              <div className="segmented pref-seg">
                {[0.75, 1, 1.25, 1.5].map((value) => (
                  <button
                    key={value}
                    className={Math.abs(zoom - value) < 0.001 ? 'is-active' : ''}
                    onClick={() => setZoom(value)}
                  >
                    {Math.round(value * 100)}%
                  </button>
                ))}
              </div>
            </div>
            <div className="pref-hint">按住 Ctrl 滚滚轮也能缩放页面</div>
            <div className="prefs-foot">
              <button
                className="btn btn-sm"
                onClick={() => setZoom(1)}
              >
                适应宽度
              </button>
              <span className="grow" />
              <button className="mini-btn" onClick={() => setPrefs(null)}>
                ✕
              </button>
            </div>
          </div>
        </Popover>
      ) : null}

      {toolbar && (
        <Popover anchor={toolbar.anchor} className="toolbar-pop">
          <div className="toolbar">
            <div className="swatches">
              {COLORS.map((color) => (
                <button key={color} className="swatch" data-color={color} title="高亮" onClick={() => makeHighlight(color)} />
              ))}
            </div>
            <div className="tb-sep" />
            <button
              className="tb-btn"
              onClick={() => {
                onLookup(toolbar.text, toolbar.context);
                setToolbar(null);
              }}
              title="翻译"
            >
              译
            </button>
            <button
              className="tb-btn"
              onClick={() => {
                void favorite(toolbar.text, toolbar.context);
                setToolbar(null);
              }}
              title="收藏"
            >
              <IconStar size={14} />
              藏
            </button>
            <button
              className="tb-btn"
              onClick={() => {
                makeHighlight('ochre', ' ');
                const last = article.highlights[article.highlights.length - 1];
                if (last) setHlPop({ anchor: toolbar.anchor, id: last.id });
              }}
              title="加笔记"
            >
              <IconPencil size={14} />
              记
            </button>
            <button
              className="tb-btn"
              onClick={() => {
                api.copy(toolbar.text);
                toast('已复制');
                setToolbar(null);
              }}
              title="复制"
            >
              <IconCopy size={14} />
            </button>
            <button className="tb-btn" onClick={() => speak(toolbar.text, settings.ttsRate)} title="朗读">
              <IconVolume size={14} />
            </button>
          </div>
        </Popover>
      )}

      {wordCard && (
        <WordCard
          anchor={wordCard.anchor}
          term={wordCard.term}
          context={wordCard.context}
          isFavorite={favoriteTerms.has(wordCard.term.toLowerCase())}
          ttsRate={settings.ttsRate}
          onToggleFavorite={(draft) => onToggleFavorite(draft)}
          onOpenDetail={(result) => {
            onLookup(wordCard.term, wordCard.context, result);
            setWordCard(null);
          }}
        />
      )}

      {hlPop && activeHl && (
        <Popover anchor={hlPop.anchor} className="hl-pop">
          <div className="hl-pop-head">
            <div className="swatches">
              {COLORS.map((color) => (
                <button
                  key={color}
                  className={`swatch ${activeHl.color === color ? 'is-selected' : ''}`}
                  data-color={color}
                  title="换颜色"
                  onClick={() => updateHighlight(activeHl.id, { color, note: noteDraft })}
                />
              ))}
            </div>
            <span style={{ flex: 1 }} />
            <button
              className="mini-btn"
              title="收藏这一句"
              onClick={() => {
                void favorite(activeHl.text, activeHl.text);
                setHlPop(null);
              }}
            >
              <IconStar size={14} />
            </button>
            <button className="mini-btn" title="朗读" onClick={() => speak(activeHl.text, settings.ttsRate)}>
              <IconVolume size={14} />
            </button>
            <button className="mini-btn" title="删除高亮" onClick={() => removeHighlight(activeHl.id)}>
              <IconTrash size={14} />
            </button>
          </div>
          <blockquote className="hl-pop-quote">{activeHl.text}</blockquote>
          <textarea
            className="note-input"
            placeholder="写一句笔记…（失焦自动保存）"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onBlur={() => updateHighlight(activeHl.id, { note: noteDraft })}
          />
        </Popover>
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Article,
  FavoriteDraft,
  Highlight,
  HighlightColor,
  Settings,
  TranslationResult,
} from '../types';
import { buildHighlightTree, type HlNode } from '../lib/highlight';
import { offsetOfPoint, selectionToRanges, type SelRange } from '../lib/selection';
import { readingMinutes, sentenceAround, wordAtOffset } from '../lib/text';
import { splitSentences } from '../lib/sentences';
import { translateText } from '../lib/translateClient';
import { speak } from '../lib/speech';
import { api } from '../lib/api';
import { Popover, anchorFromRect, type Anchor } from './Popover';
import { WordCard } from './WordCard';
import {
  IconArrowLeft,
  IconCopy,
  IconHighlighter,
  IconLayers,
  IconMoon,
  IconPencil,
  IconStar,
  IconSun,
  IconTrash,
  IconType,
  IconVolume,
  IconX,
} from '../icons';

const COLORS: HighlightColor[] = ['ochre', 'sage', 'sky', 'rose'];

const makeId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `hl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

interface Props {
  article: Article;
  settings: Settings;
  favoriteTerms: Set<string>;
  focusHighlightId: string | null;
  inspectorOpen: boolean;
  onBack: () => void;
  onPatch: (patch: Partial<Article>) => void;
  onLookup: (text: string, context?: string, preloaded?: TranslationResult) => void;
  onToggleFavorite: (draft: FavoriteDraft) => void;
  onToggleInspector: (tab?: 'trans' | 'favs' | 'notes') => void;
  onSettingsChange: (patch: Partial<Settings>) => void;
  toast: (message: string, kind?: 'info' | 'error') => void;
  /** 早期导入的 PDF 是重排文本，重新导入就能按原样显示 */
  onReimport?: () => void;
}

interface ToolbarState {
  anchor: Anchor;
  ranges: SelRange[];
  text: string;
  context: string;
}

export function Reader({
  article,
  settings,
  favoriteTerms,
  focusHighlightId,
  inspectorOpen,
  onBack,
  onPatch,
  onLookup,
  onToggleFavorite,
  onToggleInspector,
  onSettingsChange,
  toast,
  onReimport,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const hoverTimer = useRef<number | undefined>(undefined);
  const [progress, setProgress] = useState(article.progress || 0);
  const [toolbar, setToolbar] = useState<ToolbarState | null>(null);
  const [wordCard, setWordCard] = useState<{ anchor: Anchor; term: string; context: string } | null>(null);
  const [hlPop, setHlPop] = useState<{ anchor: Anchor; id: string } | null>(null);
  const [pulse, setPulse] = useState<string | null>(null);
  const [newIds, setNewIds] = useState<string[]>([]);
  const [prefs, setPrefs] = useState<Anchor | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const noteDraftRef = useRef('');
  const commitNoteRef = useRef<() => void>(() => undefined);

  // Sentence-level translation: document-provided Chinese wins, everything
  // else is filled in lazily as the reader scrolls.
  const [zhMap, setZhMap] = useState<Record<string, string>>({});
  const [failedZh, setFailedZh] = useState<string[]>([]);
  const zhRef = useRef<Record<string, string>>({});
  const failedRef = useRef<Set<string>>(new Set());
  const retriedRef = useRef<Set<string>>(new Set());
  const translateQueue = useRef<string[]>([]);
  const translateRunning = useRef(0);
  const [wide, setWide] = useState(false);
  const [cols, setCols] = useState(2);

  const paged = useMemo(() => {
    if (settings.layout !== 'paged') return false;
    if (!wide) return false;
    const total = article.paragraphs.reduce((sum, p) => sum + p.length, 0);
    return total >= 400 && article.paragraphs.length >= 3;
  }, [wide, article.paragraphs, settings.layout]);

  const activeHl = hlPop ? article.highlights.find((h) => h.id === hlPop.id) || null : null;

  // 按住 Ctrl 滚滚轮（触控板捏合也是这个事件）缩放正文字号；Ctrl + / Ctrl - / Ctrl 0 同效。
  // 放大是看得见的结果，不再弹「字号 N 像素」的提示。
  const fontSizeRef = useRef(settings.fontSize);
  fontSizeRef.current = settings.fontSize;
  useEffect(() => {
    const MIN_FONT = 15;
    const MAX_FONT = 32;
    let acc = 0;
    const apply = (delta: number) => {
      const next = Math.max(MIN_FONT, Math.min(MAX_FONT, fontSizeRef.current + delta));
      if (next === fontSizeRef.current) return;
      fontSizeRef.current = next;
      onSettingsChange({ fontSize: next });
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      // 往上滚（deltaY 为负）= 放大
      acc -= event.deltaY * scale;
      // 鼠标一格约 100，触控板是连续小增量，攒够 60 再动一档
      if (Math.abs(acc) < 60) return;
      apply(Math.sign(acc) * Math.max(1, Math.round(Math.abs(acc) / 100)));
      acc = 0;
    };
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.key === '=' || event.key === '+') {
        event.preventDefault();
        apply(1);
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        apply(-1);
      } else if (event.key === '0') {
        event.preventDefault();
        fontSizeRef.current = 17;
        onSettingsChange({ fontSize: 17 });
      }
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
    };
  }, [onSettingsChange]);

  useEffect(() => {
    const value = activeHl?.note || '';
    setNoteDraft(value);
    noteDraftRef.current = value;
  }, [activeHl?.id]);

  // 一屏最多两栏：窗口再宽也是两栏（每栏变宽），字号调大也仍然是两栏，只有
  // 窗口窄到两栏都放不下（每栏不足 360px）时才回到单栏。
  // 用翻页模式的固定留白（左右各 80px）和栏间距（44px）来算，和 CSS 保持一致，
  // 免得量到单栏模式的 padding 导致「两栏 / 单栏」来回抖。
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const PAD_X = 160;
    const GAP = 44;
    const MIN_COL = 360;
    const measure = () => {
      const probe = document.createElement('span');
      probe.style.cssText = `position:absolute;visibility:hidden;height:0;width:${settings.measure}ch;font-size:${settings.fontSize}px;font-family:var(--font-read);`;
      el.appendChild(probe);
      const wanted = probe.getBoundingClientRect().width;
      probe.remove();
      const avail = Math.max(1, el.clientWidth - PAD_X);
      const target = Math.max(wanted, MIN_COL);
      let next = Math.max(1, Math.min(2, Math.ceil(avail / target)));
      const colWidth = (avail - GAP * (next - 1)) / next;
      if (next === 2 && colWidth < MIN_COL) next = 1;
      setWide(next >= 2);
      setCols(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [settings.measure, settings.fontSize]);

  // In two column mode the article flows horizontally. Columns are laid out by
  // the browser, so instead of scrolling (whose max offset never lines up with a
  // column edge) the whole article is translated by an exact column stride.
  // One “page” is a full screen of columns: nothing gets cut at either edge.
  const articleElRef = useRef<HTMLElement | null>(null);
  const articleIdRef = useRef(article.id);
  useEffect(() => {
    articleIdRef.current = article.id;
  }, [article.id]);
  const pagingRef = useRef({ stride: 0, perView: 2, columns: 1, pages: 1, maxShift: 0, ready: false });
  const pageRef = useRef(0);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [shift, setShift] = useState(0);
  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;

  const applyPage = useCallback(
    (index: number, options: { silent?: boolean } = {}) => {
      const geo = pagingRef.current;
      if (!geo.ready) return;
      const next = Math.max(0, Math.min(geo.pages - 1, index));
      const target = Math.min(next * geo.perView * geo.stride, geo.maxShift);
      pageRef.current = next;
      setPage(next);
      setShift(target);
      if (options.silent) return;
      const value = geo.pages > 1 ? next / (geo.pages - 1) : 0;
      setProgress(value);
      const owner = article.id;
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        // 切走文章后定时器可能才到点，别把进度写到新文章上
        if (articleIdRef.current === owner) onPatch({ progress: value });
      }, 600);
    },
    [onPatch]
  );

  // Measure the column geometry: how many columns fit, how wide they really are
  // (the browser stretches `column-width` to fill the line), and how many there
  // are in total.
  const measurePaging = useCallback(() => {
    const el = scrollRef.current;
    const art = articleElRef.current;
    if (!el || !art) return;
    const cs = getComputedStyle(art);
    const gap = parseFloat(cs.columnGap) || 0;
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const wanted = parseFloat(cs.columnWidth) || 0;
    const avail = Math.max(1, el.clientWidth - padL - padR);
    // 设了 column-count 之后，浏览器给的就是每屏固定几栏、各栏平分宽度
    const declared = parseInt(cs.columnCount, 10);
    const perView = Math.max(
      1,
      Math.min(2, Number.isFinite(declared) && declared > 0 ? declared : Math.floor((avail + gap) / (wanted + gap)) || 1)
    );
    const used = (avail - gap * (perView - 1)) / perView;
    const stride = Math.max(1, used + gap);

    // 每一栏的左边界都是相同的像素值，统计不同的左边界即可得到总栏数；
    // 列间距是分数像素，步长必须用实测值，否则翻几页之后会差出一两个像素。
    const raw: number[] = [];
    const seen = new Set<number>();
    art.querySelectorAll<HTMLElement>('.sent, .article-end').forEach((node) => {
      const rect = node.getBoundingClientRect();
      if (!rect.width && !rect.height) return;
      raw.push(rect.left);
      seen.add(Math.round(rect.left));
    });
    const columns = Math.max(1, seen.size);
    const measuredStride = columns > 1 ? (Math.max(...raw) - Math.min(...raw)) / (columns - 1) : 0;
    const realStride = measuredStride > 1 ? measuredStride : stride;
    const perViewByMeasure = Math.max(1, Math.round((avail + gap) / realStride) || 1);
    const perViewFinal = Math.min(perView, perViewByMeasure);
    const pages = Math.max(1, Math.ceil(columns / perViewFinal));
    // 每翻一屏都从新的一栏开始：宁可最后一屏只放剩下的两三栏，也不把上一屏
    // 读过的栏再摆到左边重复一遍。
    const maxShift = Math.max(0, (columns - 1) * realStride);
    pagingRef.current = {
      stride: realStride,
      perView: perViewFinal,
      columns,
      pages,
      maxShift,
      ready: true,
    };
    setPages(pages);
    applyPage(pageRef.current, { silent: true });
    // 页数会因为字号、译文、窗口宽度变化，进度按当前页重新对齐（不落盘）
    setProgress(pages > 1 ? Math.min(1, pageRef.current / (pages - 1)) : 0);
    return pagingRef.current;
  }, [applyPage]);

  // Re-measure whenever the column layout can change.
  useEffect(() => {
    if (!paged) {
      pagingRef.current = { ...pagingRef.current, ready: false };
      pageRef.current = 0;
      setShift(0);
      setPage(0);
      return;
    }
    const run = () => measurePaging();
    const raf = requestAnimationFrame(() => requestAnimationFrame(run));
    const timer = window.setTimeout(run, 300);
    const observer = new ResizeObserver(run);
    if (articleElRef.current) observer.observe(articleElRef.current);
    if (scrollRef.current) observer.observe(scrollRef.current);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [paged, cols, article.id, settings.fontSize, settings.measure, settings.lineHeight, settings.bilingual, measurePaging]);

  // restore reading position
  const progressRef = useRef(article.progress || 0);
  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = Math.max(0, Math.min(1, progressRef.current || article.progress || 0));
    const apply = () => {
      if (paged) {
        const geo = measurePaging();
        const pages = geo ? geo.pages : 1;
        const index = Math.round(target * Math.max(0, pages - 1));
        applyPage(index, { silent: true });
        setProgress(pages > 1 ? index / (pages - 1) : 0);
      } else {
        const max = el.scrollHeight - el.clientHeight;
        el.scrollTop = target * Math.max(0, max);
        setProgress(target);
      }
    };
    const raf = requestAnimationFrame(() => requestAnimationFrame(apply));
    const timer = window.setTimeout(apply, 260);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [article.id, paged]);

  // jump to a specific highlight
  useEffect(() => {
    if (!focusHighlightId) return;
    const timer = window.setTimeout(() => {
      const el = bodyRef.current?.querySelector<HTMLElement>(`[data-hid="${focusHighlightId}"]`);
      if (!el) return;
      if (paged) {
        // 两栏模式：算出高亮落在第几栏，翻到那一页
        const art = articleElRef.current;
        const geo = pagingRef.current;
        if (art && geo.ready && geo.stride > 0) {
          const base = art.getBoundingClientRect().left + shift;
          const column = Math.max(0, Math.round((el.getBoundingClientRect().left - base) / geo.stride));
          applyPage(Math.floor(column / geo.perView), { silent: true });
          const value = geo.pages > 1 ? pageRef.current / (geo.pages - 1) : 0;
          setProgress(value);
        }
      } else {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      setPulse(focusHighlightId);
      window.setTimeout(() => setPulse(null), 1900);
    }, 420);
    return () => window.clearTimeout(timer);
  }, [focusHighlightId, article.id, paged, applyPage, shift]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        commitNoteRef.current();
        setToolbar(null);
        setWordCard(null);
        setHlPop(null);
        setPrefs(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('.pop')) return;
      // Commit a half-written note before the popover disappears.
      commitNoteRef.current();
      setToolbar(null);
      setHlPop(null);
      setPrefs(null);
      if (!target.closest('.article-body')) setWordCard(null);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(saveTimer.current);
      window.clearTimeout(hoverTimer.current);
    },
    []
  );

  const highlightsByParagraph = useMemo(() => {
    const map = new Map<number, Highlight[]>();
    for (const hl of article.highlights) {
      const list = map.get(hl.pi) || [];
      list.push(hl);
      map.set(hl.pi, list);
    }
    return map;
  }, [article.highlights]);

  // ------------------------------------------------ bilingual layout
  const sentencePairs = useMemo(
    () =>
      article.paragraphs.map((paragraph, pi) => {
        const found = splitSentences(paragraph);
        const sentences = found.length ? found : [{ start: 0, end: paragraph.length, text: paragraph }];
        const zhRaw = (article.translations && article.translations[pi]) || '';
        const zhSentences = zhRaw ? splitSentences(zhRaw).map((s) => s.text) : [];
        return sentences.map((sentence, index) => {
          let zh = zhSentences[index] || '';
          if (index === sentences.length - 1 && zhSentences.length > sentences.length) {
            zh = zhSentences.slice(sentences.length - 1).join(' ');
          }
          return { ...sentence, zh };
        });
      }),
    [article.paragraphs, article.translations]
  );

  const pumpTranslations = useCallback(function pump(): void {
    while (translateRunning.current < 4 && translateQueue.current.length) {
      const text = translateQueue.current.shift() as string;
      translateRunning.current += 1;
      translateText(text)
        .then((result) => {
          const zh = (result.translation || '').trim();
          if (!zh) throw new Error('empty');
          zhRef.current = { ...zhRef.current, [text]: zh };
          setZhMap(zhRef.current);
        })
        .catch(() => {
          // One quiet retry: free endpoints hiccup, and a second attempt turns
          // most transient failures into a translation.
          if (!retriedRef.current.has(text)) {
            retriedRef.current.add(text);
            window.setTimeout(() => {
              if (zhRef.current[text]) return;
              if (!translateQueue.current.includes(text)) translateQueue.current.push(text);
              pump();
            }, 4000);
            return;
          }
          failedRef.current.add(text);
          setFailedZh(Array.from(failedRef.current));
          if (failedRef.current.size === 3) {
            toast('译文服务暂时不可用，句子下的「重试」可以再试一次', 'error');
          }
        })
        .finally(() => {
          translateRunning.current -= 1;
          pump();
        });
    }
  }, []);

  const retryTranslation = (text: string) => {
    failedRef.current.delete(text);
    setFailedZh(Array.from(failedRef.current));
    if (!translateQueue.current.includes(text)) translateQueue.current.push(text);
    pumpTranslations();
  };

  useEffect(() => {
    zhRef.current = {};
    failedRef.current = new Set();
    retriedRef.current = new Set();
    translateQueue.current = [];
    setZhMap({});
    setFailedZh([]);
  }, [article.id]);

  useEffect(() => {
    if (!settings.bilingual) return;
    const root = scrollRef.current;
    const body = bodyRef.current;
    if (!root || !body) return;
    const observer = new IntersectionObserver(
      (entries) => {
        let added = false;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const text = (entry.target.textContent || '').trim();
          if (!text || zhRef.current[text] || failedRef.current.has(text)) continue;
          if (translateQueue.current.includes(text)) continue;
          translateQueue.current.push(text);
          added = true;
        }
        if (added) pumpTranslations();
      },
      { root, rootMargin: paged ? '200px 900px' : '600px 0px' }
    );
    body.querySelectorAll('p.sent').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [settings.bilingual, article.id, paged, pumpTranslations]);

  // Wheel / trackpad / keys turn one whole screen of columns. Because the page
  // index is tracked separately from the animation there is no way for a turn to
  // be swallowed mid-transition.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !paged) return;
    let acc = 0;
    let pending = 0;
    let flushTimer = 0;

    // 连滚时不丢输入：把攒下的格数合并成一次翻页，每 70ms 冲一次
    const flush = () => {
      flushTimer = 0;
      const steps = pending;
      pending = 0;
      if (steps) applyPage(pageRef.current + steps);
    };
    const queue = (steps: number) => {
      pending += steps;
      if (!flushTimer) flushTimer = window.setTimeout(flush, 70);
    };

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      // 横向滚轮 / Shift+滚轮 也当成翻页
      const raw = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!raw) return;
      event.preventDefault();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1;
      const delta = raw * scale;
      // 鼠标滚轮一格通常 100~120；触控板是连续小增量，需要多攒一点
      if (Math.abs(delta) >= 40) {
        acc = 0;
        queue(Math.sign(delta));
        return;
      }
      acc += delta;
      if (Math.abs(acc) < 120) return;
      const direction = Math.sign(acc);
      acc = 0;
      queue(direction);
    };

    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === 'PageDown' || event.key === 'ArrowDown') {
        event.preventDefault();
        applyPage(pageRef.current + 1);
      } else if (event.key === 'PageUp' || event.key === 'ArrowUp') {
        event.preventDefault();
        applyPage(pageRef.current - 1);
      } else if (event.key === ' ') {
        event.preventDefault();
        applyPage(pageRef.current + (event.shiftKey ? -1 : 1));
      } else if (event.key === 'Home') {
        event.preventDefault();
        applyPage(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        applyPage(pagingRef.current.pages - 1);
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(flushTimer);
    };
  }, [paged, applyPage]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    if (paged) {
      // 两栏模式靠 translate 翻页；万一还有残留滚动（比如选中后自动滚动），归零
      if (el.scrollLeft !== 0) el.scrollLeft = 0;
      commitNoteRef.current();
      setToolbar(null);
      setWordCard(null);
      setHlPop(null);
      return;
    }
    const max = el.scrollHeight - el.clientHeight;
    const offset = el.scrollTop;
    const value = max > 0 ? Math.max(0, Math.min(1, offset / max)) : 0;
    setProgress(value);
    commitNoteRef.current();
    setToolbar(null);
    setWordCard(null);
    setHlPop(null);
    window.clearTimeout(saveTimer.current);
    const owner = article.id;
    saveTimer.current = window.setTimeout(() => {
      if (articleIdRef.current === owner) onPatch({ progress: value });
    }, 600);
  };

  const readSelection = useCallback((): { ranges: SelRange[]; text: string; anchor: Anchor } | null => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const body = bodyRef.current;
    if (!body || !body.contains(range.commonAncestorContainer)) return null;
    const ranges = selectionToRanges(body, range);
    if (!ranges.length) return null;
    const text = ranges
      .map((r) => r.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return null;
    const rect = range.getBoundingClientRect();
    return { ranges, text, anchor: anchorFromRect(rect) };
  }, []);

  const handleMouseUp = () => {
    window.setTimeout(() => {
      const picked = readSelection();
      if (!picked) return;
      const first = picked.ranges[0];
      const paragraph = article.paragraphs[first.pi] || '';
      setToolbar({
        ...picked,
        context: sentenceAround(paragraph, first.start, first.end),
      });
      setWordCard(null);
      setHlPop(null);
    }, 10);
  };

  const handleDoubleClick = () => {
    window.setTimeout(() => {
      const picked = readSelection();
      if (!picked) return;
      const raw = picked.text
        .replace(/^[^A-Za-z'’]+/, '')
        .replace(/[^A-Za-z'。’']+$/, '')
        .trim();
      if (!raw) return;
      const first = picked.ranges[0];
      const paragraph = article.paragraphs[first.pi] || '';
      const context = sentenceAround(paragraph, first.start, first.end);
      if (raw.split(/\s+/).length > 8) {
        onLookup(raw, context);
        return;
      }
      setWordCard({ anchor: picked.anchor, term: raw, context });
      setToolbar(null);
    }, 10);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!settings.hoverLookup) return;
    if (window.getSelection()?.toString().trim()) return;
    const { clientX, clientY } = e;
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      const caret = document.caretRangeFromPoint(clientX, clientY);
      if (!caret) return;
      const node = caret.startContainer;
      const element = node.nodeType === 3 ? node.parentElement : (node as HTMLElement);
      const paragraph = element?.closest<HTMLElement>('p[data-pi]');
      if (!paragraph) return;
      const pi = Number(paragraph.dataset.pi);
      const text = article.paragraphs[pi] || paragraph.textContent || '';
      const base = Number(paragraph.dataset.start || 0);
      const offset = base + offsetOfPoint(paragraph, node, caret.startOffset);
      const found = wordAtOffset(text, offset);
      if (!found) return;
      if (wordCard && wordCard.term.toLowerCase() === found.word.toLowerCase()) return;
      const range = document.createRange();
      range.setStart(node, caret.startOffset);
      range.collapse(true);
      const rect = range.getBoundingClientRect();
      setWordCard({
        anchor: { x: rect.left, y: rect.bottom, w: 1, h: 0 },
        term: found.word,
        context: sentenceAround(text, found.start, found.end),
      });
      setToolbar(null);
    }, 420);
  };

  const clearSelection = () => window.getSelection()?.removeAllRanges();

  const applyHighlight = (color: HighlightColor) => {
    if (!toolbar) return;
    const now = Date.now();
    const created: Highlight[] = toolbar.ranges.map((r) => ({
      id: makeId(),
      pi: r.pi,
      start: r.start,
      end: r.end,
      color,
      text: r.text,
      createdAt: now,
    }));
    onPatch({ highlights: [...article.highlights, ...created] });
    setNewIds(created.map((c) => c.id));
    window.setTimeout(() => setNewIds([]), 700);
    setToolbar(null);
    clearSelection();
    toast(created.length > 1 ? `已高亮 ${created.length} 段` : '已高亮');
  };

  const createNoteHighlight = () => {
    if (!toolbar) return;
    const now = Date.now();
    const created: Highlight[] = toolbar.ranges.map((r) => ({
      id: makeId(),
      pi: r.pi,
      start: r.start,
      end: r.end,
      color: 'ochre',
      text: r.text,
      createdAt: now,
    }));
    onPatch({ highlights: [...article.highlights, ...created] });
    setHlPop({ anchor: toolbar.anchor, id: created[0].id });
    setToolbar(null);
    clearSelection();
  };

  const favoriteTerm = async (term: string, context: string) => {
    const base: FavoriteDraft = {
      term,
      kind: 'word',
      translation: '',
      context,
      articleId: article.id,
      articleTitle: article.title,
    };
    try {
      const result = await translateText(term);
      onToggleFavorite({
        ...base,
        kind: result.kind,
        translation: result.brief || result.translation,
        phonetic: result.phonetic.us || result.phonetic.uk || '',
      });
    } catch {
      onToggleFavorite(base);
    }
  };

  const lookupSelection = () => {
    if (!toolbar) return;
    onLookup(toolbar.text, toolbar.context);
    setToolbar(null);
  };

  const copySelection = () => {
    if (!toolbar) return;
    api.copy(toolbar.text);
    toast('已复制');
    setToolbar(null);
  };

  const updateHighlight = (id: string, patch: Partial<Highlight>) => {
    onPatch({
      highlights: article.highlights.map((h) => (h.id === id ? { ...h, ...patch } : h)),
    });
  };

  const removeHighlight = (id: string) => {
    onPatch({ highlights: article.highlights.filter((h) => h.id !== id) });
    setHlPop(null);
    toast('已删除高亮');
  };

  const commitNote = useCallback(() => {
    if (!activeHl) return;
    const value = noteDraftRef.current;
    if ((activeHl.note || '') === value) return;
    onPatch({
      highlights: article.highlights.map((h) => (h.id === activeHl.id ? { ...h, note: value } : h)),
    });
  }, [activeHl, article.highlights, onPatch]);

  useEffect(() => {
    commitNoteRef.current = commitNote;
  }, [commitNote]);

  const words = article.wordCount || 0;
  const minutes = readingMinutes(words);

  // 高亮可以一层套一层：外层是句子，内层是单词。点击时最里面（也就是最短的）
  // 那个高亮优先弹出，短高亮的笔记不会被句子的高亮盖住。
  const renderHlNodes = (nodes: Array<HlNode | string>, depth = 0): React.ReactNode[] =>
    nodes.map((node, index) => {
      if (typeof node === 'string') return <span key={`t${index}`}>{node}</span>;
      const hl = node.hl;
      const hasInner = node.children.some((child) => typeof child !== 'string');
      return (
        <mark
          key={`${hl.id}-${index}`}
          data-hid={hl.id}
          className={[
            'hl',
            `hl-${hl.color}`,
            depth > 0 ? 'is-inner' : '',
            hasInner ? 'is-outer' : '',
            pulse === hl.id ? 'is-focus' : '',
            newIds.includes(hl.id) ? 'is-new' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          onClick={(e) => {
            e.stopPropagation();
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            setHlPop({ anchor: anchorFromRect(rect), id: hl.id });
            setToolbar(null);
            setWordCard(null);
          }}
        >
          {renderHlNodes(node.children, depth + 1)}
          {node.showNote ? <span className="hl-note-dot" /> : null}
        </mark>
      );
    });

  const renderParagraph = (pi: number) => {
    const pairs = sentencePairs[pi] || [];
    const marks = highlightsByParagraph.get(pi) || [];
    return (
      <div className="para" key={pi} data-num={String(pi + 1).padStart(2, '0')}>
        {pairs.map((sentence, index) => {
          const local: Highlight[] = marks
            .filter((h) => h.end > sentence.start && h.start < sentence.end)
            .map((h) => ({
              ...h,
              start: Math.max(0, h.start - sentence.start),
              end: Math.min(sentence.end - sentence.start, h.end - sentence.start),
              note: h.end <= sentence.end ? h.note : undefined,
            }));
          const tree = buildHighlightTree(sentence.text, local);
          const zh = sentence.zh || zhMap[sentence.text] || '';
          const failed = !sentence.zh && !zh && failedZh.includes(sentence.text);
          return (
            <div className="pair" key={index}>
              <p className="sent" lang="en" data-pi={pi} data-start={sentence.start}>
                {renderHlNodes(tree)}
              </p>
              {settings.bilingual ? (
                zh ? (
                  <p className="sent-zh">{zh}</p>
                ) : failed ? (
                  <p className="sent-zh is-missing">
                    <button className="zh-retry" onClick={() => retryTranslation(sentence.text)}>
                      没译出来 · 重试
                    </button>
                  </p>
                ) : (
                  <p className="sent-zh is-pending" aria-hidden="true" />
                )
              ) : null}
            </div>
          );
        })}
      </div>
    );
  };

  const bodyProps = {
    ref: bodyRef,
    onMouseUp: handleMouseUp,
    onDoubleClick: handleDoubleClick,
    onMouseMove: handleMouseMove,
    onMouseLeave: () => window.clearTimeout(hoverTimer.current),
  };

  return (
    <div className="reader">
      <div className="reader-top">
        <button className="icon-btn" onClick={onBack} title="返回书架">
          <IconArrowLeft size={18} />
        </button>
        <div className="reader-head">
          <div className="reader-title">{article.title}</div>
          <div className="reader-sub">
            <span>{Math.round(progress * 100)}%</span>
            {paged && pages > 1 ? (
              <>
                <span>·</span>
                <span>
                  第 {page + 1} / {pages} 页
                </span>
              </>
            ) : null}
            <span>·</span>
            <span>{words} 词</span>
            <span>·</span>
            <span>{minutes} 分钟</span>
            {article.pages ? (
              <>
                <span>·</span>
                <span>共 {article.pages} 页</span>
              </>
            ) : null}
          </div>
        </div>
        <div className="reader-tools">
          <button
            className="icon-btn"
            title="排版"
            onClick={(e) => {
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setPrefs((prev) => (prev ? null : anchorFromRect(rect)));
            }}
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

      <div
        className={paged ? 'reader-scroll is-paged' : 'reader-scroll'}
        ref={scrollRef}
        onScroll={handleScroll}
      >
        <article
          className="article"
          ref={articleElRef}
          style={
            {
              '--reader-font': `${settings.fontSize}px`,
              '--reader-lh': String(settings.lineHeight),
              '--reader-measure': `${settings.measure}ch`,
              ...(paged ? { columnCount: cols } : {}),
              // 对齐到物理像素，避免小数位移让文字发虚（Windows 上 sin 明显）
              ...(paged ? { transform: `translateX(${-(Math.round(shift * dpr) / dpr)}px)` } : {}),
            } as React.CSSProperties
          }
        >
          <header className="article-head">
            <h1 className="article-title">{article.title}</h1>
            <div className="article-meta">
              {article.source ? (
                <>
                  <span>{article.source}</span>
                  <span className="dot" />
                </>
              ) : null}
              <span>{words} 词</span>
              <span className="dot" />
              <span>{minutes} 分钟</span>
              {article.highlights.length ? (
                <>
                  <span className="dot" />
                  <span>{article.highlights.length} 处标记</span>
                </>
              ) : null}
            </div>
            {onReimport && /\.pdf$/i.test(article.source || '') ? (
              <div className="pdf-hint">
                这篇是从 PDF 里提取文字重排的，分栏、题号这些原样会走形。
                <button className="link-btn" onClick={onReimport}>
                  重新导入同一个 PDF，按原样显示
                </button>
              </div>
            ) : null}
          </header>

          <div className="article-body" {...bodyProps}>
            {article.paragraphs.map((_, pi) => renderParagraph(pi))}
          </div>

          <div className="article-end">全文完</div>
        </article>
      </div>

      {toolbar && (
        <Popover anchor={toolbar.anchor} className="toolbar-pop">
          <div className="toolbar">
            <div className="swatches">
              {COLORS.map((color) => (
                <button
                  key={color}
                  className="swatch"
                  data-color={color}
                  title="高亮"
                  onClick={() => applyHighlight(color)}
                />
              ))}
            </div>
            <div className="tb-sep" />
            <button className="tb-btn" onClick={lookupSelection} title="翻译">
              译
            </button>
            <button
              className="tb-btn"
              onClick={() => {
                favoriteTerm(toolbar.text, toolbar.context);
                setToolbar(null);
              }}
              title="收藏"
            >
              <IconStar size={14} />
              藏
            </button>
            <button className="tb-btn" onClick={createNoteHighlight} title="加笔记">
              <IconPencil size={14} />
              记
            </button>
            <button className="tb-btn" onClick={copySelection} title="复制">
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
                  onClick={() => updateHighlight(activeHl.id, { color, note: noteDraftRef.current })}
                />
              ))}
            </div>
            <span style={{ flex: 1 }} />
            <button
              className="mini-btn"
              title="收藏这一句"
              onClick={() => {
                favoriteTerm(activeHl.text, sentenceAround(article.paragraphs[activeHl.pi] || '', activeHl.start, activeHl.end));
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
            onChange={(e) => {
              setNoteDraft(e.target.value);
              noteDraftRef.current = e.target.value;
            }}
            onBlur={() => commitNoteRef.current()}
          />
        </Popover>
      )}

      {prefs && (
        <Popover anchor={prefs} className="prefs">
          <div className="prefs-title">排版</div>
          <label className="pref-row">
            <span>字号</span>
            <input
              className="range"
              type="range"
              min={15}
              max={32}
              step={1}
              value={settings.fontSize}
              onChange={(e) => onSettingsChange({ fontSize: Number(e.target.value) })}
            />
            <b>{settings.fontSize}</b>
          </label>          <label className="pref-row">
            <span>行距</span>
            <input
              className="range"
              type="range"
              min={1.5}
              max={2.4}
              step={0.05}
              value={settings.lineHeight}
              onChange={(e) => onSettingsChange({ lineHeight: Number(e.target.value) })}
            />
            <b>{settings.lineHeight.toFixed(2)}</b>
          </label>
          <div className="pref-row">
            <span>翻页</span>
            <div className="segmented pref-seg">
              <button
                className={settings.layout === 'scroll' ? 'is-active' : ''}
                onClick={() => onSettingsChange({ layout: 'scroll' })}
              >
                上下滚动
              </button>
              <button
                className={settings.layout === 'paged' ? 'is-active' : ''}
                onClick={() => onSettingsChange({ layout: 'paged' })}
              >
                两栏翻页
              </button>
            </div>
          </div>
          <label className="pref-row">
            <span>栏宽</span>
            <input
              className="range"
              type="range"
              min={44}
              max={86}
              step={2}
              value={settings.measure}
              onChange={(e) => onSettingsChange({ measure: Number(e.target.value) })}
            />
            <b>{settings.measure}</b>
          </label>
          <div className="pref-row">
            <span>译文</span>
            <button
              className={`pref-toggle ${settings.bilingual ? 'is-on' : ''}`}
              onClick={() => onSettingsChange({ bilingual: !settings.bilingual })}
              title={settings.bilingual ? '隐藏中文译文' : '显示中文译文'}
            >
              <i />
              <b>{settings.bilingual ? '一句一译' : '只看英文'}</b>
            </button>
          </div>
          <div className="pref-hint">按住 Ctrl 滚滚轮可以缩放字号（Ctrl + / Ctrl - / Ctrl 0 也行）</div>
          <div className="prefs-foot">
            <button
              className="btn btn-sm"
              onClick={() => onSettingsChange({ fontSize: 17, lineHeight: 1.5, measure: 68, layout: 'scroll' })}
            >
              恢复默认
            </button>
            <span className="grow" />
            <button className="mini-btn" onClick={() => setPrefs(null)}>
              <IconX size={14} />
            </button>
          </div>
        </Popover>
      )}

      {!toolbar && !wordCard && !hlPop && article.paragraphs.length === 0 && (
        <div className="empty" style={{ margin: 40 }}>
          <h3>这篇文章是空的</h3>
          <p>重新导入一份文本，或粘贴一段内容。</p>
        </div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Article,
  FavoriteDraft,
  Highlight,
  HighlightColor,
  Settings,
  TranslationResult,
} from '../types';
import { buildSegments } from '../lib/highlight';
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
  const [colWidth, setColWidth] = useState(0);

  const activeHl = hlPop ? article.highlights.find((h) => h.id === hlPop.id) || null : null;

  useEffect(() => {
    const value = activeHl?.note || '';
    setNoteDraft(value);
    noteDraftRef.current = value;
  }, [activeHl?.id]);

  // Two columns once the window can hold two readable columns. The column width
  // is capped by the reading measure but shrinks so that exactly two columns fit.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const probe = document.createElement('span');
      probe.style.cssText = `position:absolute;visibility:hidden;height:0;width:${settings.measure}ch;font-size:${settings.fontSize}px;font-family:var(--font-read);`;
      el.appendChild(probe);
      const wanted = probe.getBoundingClientRect().width;
      probe.remove();
      const width = el.clientWidth;
      // padding 64 + 64, column gap 76
      const fits = Math.floor((width - 128 - 76) / 2);
      setWide(fits >= 470);
      setColWidth(Math.round(Math.min(wanted, fits)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [settings.measure, settings.fontSize]);

  const paged = useMemo(() => {
    if (!wide) return false;
    const total = article.paragraphs.reduce((sum, p) => sum + p.length, 0);
    return total >= 400 && article.paragraphs.length >= 3;
  }, [wide, article.paragraphs]);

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
        const max = el.scrollWidth - el.clientWidth;
        el.scrollLeft = target * Math.max(0, max);
      } else {
        const max = el.scrollHeight - el.clientHeight;
        el.scrollTop = target * Math.max(0, max);
      }
      setProgress(target);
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
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setPulse(focusHighlightId);
      window.setTimeout(() => setPulse(null), 1900);
    }, 420);
    return () => window.clearTimeout(timer);
  }, [focusHighlightId, article.id]);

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
    while (translateRunning.current < 3 && translateQueue.current.length) {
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

  // In two column mode the article flows horizontally, one screen per column:
  // the wheel scrolls a column at a time and snaps to the column edge.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !paged) return;
    const articleEl = el.querySelector<HTMLElement>('.article');
    if (!articleEl) return;
    let acc = 0;
    let lastTurn = 0;

    const pitch = () => {
      const styles = getComputedStyle(articleEl);
      const gap = parseFloat(styles.columnGap) || 0;
      const padding = (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0);
      const wanted = parseFloat(styles.columnWidth) || 0;
      const available = Math.max(0, el.clientWidth - padding);
      // Chromium stretches columns to fill the line, so derive the used width
      // from how many of the requested columns fit.
      const count = Math.max(1, Math.floor((available + gap) / (wanted + gap)) || 1);
      const used = (available - gap * (count - 1)) / count;
      return Math.max(1, used + gap);
    };

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      event.preventDefault();
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      acc += delta;
      if (Math.abs(acc) < 40) return;
      const now = Date.now();
      if (now - lastTurn < 180) return;
      lastTurn = now;
      const direction = Math.sign(acc);
      acc = 0;
      const step = pitch();
      const max = el.scrollWidth - el.clientWidth;
      const current = Math.round(el.scrollLeft / step);
      const target = Math.max(0, Math.min(max, (current + direction) * step));
      el.scrollTo({ left: target, behavior: 'smooth' });
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
    };
  }, [paged]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const max = paged ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight;
    const offset = paged ? el.scrollLeft : el.scrollTop;
    const value = max > 0 ? Math.max(0, Math.min(1, offset / max)) : 0;
    setProgress(value);
    commitNoteRef.current();
    setToolbar(null);
    setWordCard(null);
    setHlPop(null);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => onPatch({ progress: value }), 600);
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
          const segments = buildSegments(sentence.text, local);
          const zh = sentence.zh || zhMap[sentence.text] || '';
          const failed = !sentence.zh && !zh && failedZh.includes(sentence.text);
          return (
            <div className="pair" key={index}>
              <p className="sent" data-pi={pi} data-start={sentence.start}>
                {segments.map((segment, segIndex) => {
                  if (!segment.hl) return <span key={segIndex}>{segment.text}</span>;
                  const hl = segment.hl;
                  return (
                    <mark
                      key={segIndex}
                      data-hid={hl.id}
                      className={[
                        'hl',
                        `hl-${hl.color}`,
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
                      {segment.text}
                      {segment.isLastOfHl ? <span className="hl-note-dot" /> : null}
                    </mark>
                  );
                })}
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
            <span>·</span>
            <span>{words} 词</span>
            <span>·</span>
            <span>{minutes} 分钟</span>
            {article.pages ? (
              <>
                <span>·</span>
                <span>PDF {article.pages} 页</span>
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
          style={
            {
              '--reader-font': `${settings.fontSize}px`,
              '--reader-lh': String(settings.lineHeight),
              '--reader-measure': `${settings.measure}ch`,
              ...(paged && colWidth ? { columnWidth: `${colWidth}px` } : {}),
            } as React.CSSProperties
          }
        >
          <header className="article-head">
            <div className="article-kicker">
              Reading <span>·</span> {article.highlights.length} 处标记
            </div>
            <h1 className="article-title">{article.title}</h1>
            <div className="article-meta">
              {article.source ? (
                <>
                  <span>{article.source}</span>
                  <span className="dot" />
                </>
              ) : null}
              <span>{words} words</span>
              <span className="dot" />
              <span>{minutes} min</span>
              {article.highlights.length ? (
                <>
                  <span className="dot" />
                  <span>{article.highlights.length} highlights</span>
                </>
              ) : null}
            </div>
          </header>

          <div className="article-body" {...bodyProps}>
            {article.paragraphs.map((_, pi) => renderParagraph(pi))}
          </div>

          <div className="article-end">End of text</div>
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
              max={27}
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
          <div className="prefs-foot">
            <button
              className="btn btn-sm"
              onClick={() => onSettingsChange({ fontSize: 19, lineHeight: 1.9, measure: 64 })}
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

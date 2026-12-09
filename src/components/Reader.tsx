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

  const activeHl = hlPop ? article.highlights.find((h) => h.id === hlPop.id) || null : null;

  useEffect(() => {
    const value = activeHl?.note || '';
    setNoteDraft(value);
    noteDraftRef.current = value;
  }, [activeHl?.id]);

  // restore reading position
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = Math.max(0, Math.min(1, article.progress || 0));
    const apply = () => {
      const max = el.scrollHeight - el.clientHeight;
      el.scrollTop = target * Math.max(0, max);
      setProgress(target);
    };
    const raf = requestAnimationFrame(() => requestAnimationFrame(apply));
    const timer = window.setTimeout(apply, 260);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [article.id]);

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

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    const value = max > 0 ? Math.max(0, Math.min(1, el.scrollTop / max)) : 0;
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
      const text = paragraph.textContent || '';
      const offset = offsetOfPoint(paragraph, node, caret.startOffset);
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
            title={settings.theme === 'paper' ? '夜间模式' : '日间模式'}
            onClick={() => onSettingsChange({ theme: settings.theme === 'paper' ? 'night' : 'paper' })}
          >
            {settings.theme === 'paper' ? <IconMoon size={16} /> : <IconSun size={17} />}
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

      <div className="reader-scroll" ref={scrollRef} onScroll={handleScroll}>
        <article
          className="article"
          style={
            {
              '--reader-font': `${settings.fontSize}px`,
              '--reader-lh': String(settings.lineHeight),
              '--reader-measure': `${settings.measure}ch`,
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

          <div
            className="article-body"
            ref={bodyRef}
            onMouseUp={handleMouseUp}
            onDoubleClick={handleDoubleClick}
            onMouseMove={handleMouseMove}
            onMouseLeave={() => window.clearTimeout(hoverTimer.current)}
          >
            {article.paragraphs.map((paragraph, pi) => {
              const segments = buildSegments(paragraph, highlightsByParagraph.get(pi) || []);
              return (
                <p key={pi} data-pi={pi} data-num={String(pi + 1).padStart(2, '0')}>
                  {segments.map((segment, index) => {
                    if (!segment.hl) return <span key={index}>{segment.text}</span>;
                    const hl = segment.hl;
                    return (
                      <mark
                        key={index}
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
              );
            })}

            <div className="article-end">End of text</div>
          </div>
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
          </label>
          <label className="pref-row">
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

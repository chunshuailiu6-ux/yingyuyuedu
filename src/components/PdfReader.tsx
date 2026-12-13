import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  Article,
  FavoriteDraft,
  HlRect,
  Highlight,
  HighlightColor,
  OcrWord,
  Settings,
  TranslationResult,
} from '../types';
import { api } from '../lib/api';
import {
  baselineOffset,
  openPdf,
  pageRuns,
  pageSize,
  renderPageCanvas,
  renderPageForOcr,
  type PdfDoc,
  type PdfLine,
  type PdfPage,
} from '../lib/pdf';
import { speak } from '../lib/speech';
import { wordsToLines } from '../lib/ocrText';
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
/** 跟正文一致的字体栈，PDF 按行复刻时用 */
const PDF_FONT = "var(--font-read)";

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

interface PageEntry {
  index: number;
  page: PdfPage;
  width: number;
  height: number;
}

interface PageContent {
  lines: PdfLine[];
  /** 扫描件或缺图页面的位图底子 */
  canvas?: HTMLCanvasElement;
  canvasScale: number;
}

/** 扫描件：本地 OCR 出来的词和词框（位图像素），用来铺一层看不见的真文字 */
interface OcrState {
  status: 'idle' | 'running' | 'done' | 'error';
  words: OcrWord[];
  width: number;
  height: number;
  error?: string;
}

/** 整本扫描件转正文的进度 */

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

/** 页面坐标（0~1）↔ 屏幕坐标；上下收一点，让底色贴着字 */
function rectToFraction(rect: DOMRect, pageRect: DOMRect): HlRect {
  return {
    x: (rect.left - pageRect.left) / pageRect.width,
    y: (rect.top - pageRect.top + rect.height * 0.1) / pageRect.height,
    w: rect.width / pageRect.width,
    h: (rect.height * 0.8) / pageRect.height,
  };
}

function pageOfNode(node: Node | null): HTMLElement | null {
  if (!node) return null;
  const el = node.nodeType === 1 ? (node as HTMLElement) : node.parentElement;
  return el ? el.closest<HTMLElement>('.pdf-page') : null;
}

function contextAround(text: string, start: number, end: number): string {
  const from = Math.max(0, start - 60);
  const to = Math.min(text.length, end + 60);
  return text.slice(from, to).replace(/\s+/g, ' ').trim();
}

const CJK_CHAR = /[\u2E80-\u9FFF\u3000-\u303F\uF900-\uFAFF\uFF00-\uFFEF]/;

/**
 * 两块文字之间该不该补一个空格（只影响选中复制，不影响摆放）：
 * 同一行里隔得远就补；换行处英文之间补、中文之间不补。
 */
function sepAfter(runs: PdfLine[], index: number): boolean {
  const run = runs[index];
  const next = runs[index + 1];
  if (!run || !next) return false;
  if (CJK_CHAR.test(run.str.slice(-1)) || CJK_CHAR.test(next.str.slice(0, 1))) return false;
  const tolerance = Math.min(run.fontSize, next.fontSize) * 0.5;
  if (Math.abs(next.baseline - run.baseline) > tolerance) return true;
  const gap = next.left - (run.left + run.width);
  return gap > Math.min(run.fontSize, next.fontSize) * 0.12;
}

/** 扫描件没有文字层：把 OCR 出来的词按原位置摆成一行行文字，页面上只显示这些字 */
/**
 * 把一次选区换算成页面上的框。
 * 文字层是透明的，浏览器自己画的选区跟原图对不齐（会看出「重影」），所以这里
 * 按文字块在 PDF 里的左边界和宽度，用「选中的字占整块的比例」切出框来：
 * 框永远贴着原图上的字，选一个词就只有那一个词，不会整行都亮。
 */
/** 每个文字块内部每个字的左边缘：量一次缓存起来，拖选时不做重复布局计算 */
const charEdges = new WeakMap<HTMLElement, { key: string; edges: number[] }>();

function edgesFor(span: HTMLElement, layoutKey: string): number[] {
  const cached = charEdges.get(span);
  if (cached && cached.key === layoutKey) return cached.edges;
  const node = span.firstChild;
  const content = node?.textContent || '';
  const box = span.getBoundingClientRect();
  const edges: number[] = [];
  if (node && content && box.width > 0) {
    for (let i = 0; i < content.length; i += 1) {
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      edges.push(range.getBoundingClientRect().left - box.left);
    }
    edges.push(box.width);
  }
  charEdges.set(span, { key: layoutKey, edges });
  return edges;
}

function runRects(pageEl: HTMLElement, range: Range, pageRect: DOMRect, layoutKey: string): HlRect[] {
  const out: HlRect[] = [];
  for (const span of Array.from(pageEl.querySelectorAll<HTMLElement>('.pdf-run'))) {
    const node = span.firstChild;
    if (!node || node.nodeType !== Node.TEXT_NODE) continue;
    const content = node.textContent || '';
    if (!content) continue;
    try {
      if (range.comparePoint(node, 0) > 0) continue;
      if (range.comparePoint(node, content.length) < 0) continue;
    } catch {
      continue;
    }
    const start = range.startContainer === node ? Math.max(0, Math.min(range.startOffset, content.length)) : 0;
    const end = range.endContainer === node ? Math.max(0, Math.min(range.endOffset, content.length)) : content.length;
    if (end <= start) continue;
    const box = span.getBoundingClientRect();
    const width = Number(span.dataset.w || 0) || box.width;
    if (!(width > 0) || !(box.height > 0)) continue;
    const edges = edgesFor(span, layoutKey);
    const at = (offset: number) => {
      if (!edges.length || !(box.width > 0)) return offset / content.length;
      const value = edges[Math.max(0, Math.min(offset, edges.length - 1))];
      return Math.max(0, Math.min(1, value / box.width));
    };
    const left = box.left - pageRect.left;
    const top = box.top - pageRect.top;
    const x0 = left + width * at(start);
    const x1 = left + width * at(end);
    if (x1 - x0 < 0.4) continue;
    out.push({
      x: x0 / pageRect.width,
      y: top / pageRect.height,
      w: (x1 - x0) / pageRect.width,
      h: box.height / pageRect.height,
    });
  }
  return out;
}

/** 同一行上的框合并成一条，免得一行画出一堆碎条 */
function mergeRects(rects: HlRect[]): HlRect[] {
  const rows: HlRect[] = [];
  for (const rect of [...rects].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.find((item) => {
      const overlap = Math.min(item.y + item.h, rect.y + rect.h) - Math.max(item.y, rect.y);
      return overlap > Math.min(item.h, rect.h) * 0.5;
    });
    if (!row) {
      rows.push({ ...rect });
      continue;
    }
    const right = Math.max(row.x + row.w, rect.x + rect.w);
    const bottom = Math.max(row.y + row.h, rect.y + rect.h);
    row.x = Math.min(row.x, rect.x);
    row.y = Math.min(row.y, rect.y);
    row.w = right - row.x;
    row.h = bottom - row.y;
  }
  return rows;
}

function ocrRuns(words: OcrWord[], unit: number): PdfLine[] {
  if (!words.length || !(unit > 0)) return [];
  const boxes = words
    .map((word) => ({
      str: (word.text || '').trim(),
      left: word.x0 * unit,
      right: word.x1 * unit,
      top: word.y0 * unit,
      bottom: word.y1 * unit,
    }))
    .filter((box) => box.str && box.right - box.left > 0.5 && box.bottom - box.top > 0.5);
  if (!boxes.length) return [];

  // 先按竖直中线归行：同一行里词框高低不齐，差半行以内都算一行
  const sorted = [...boxes].sort((a, b) => (a.top + a.bottom) / 2 - (b.top + b.bottom) / 2);
  const rows: (typeof boxes)[] = [];
  let rowCenter = Number.NaN;
  for (const box of sorted) {
    const center = (box.top + box.bottom) / 2;
    const height = box.bottom - box.top;
    const last = rows[rows.length - 1];
    const lastHeight = last ? last[0].bottom - last[0].top : height;
    if (!last || Math.abs(center - rowCenter) > Math.max(height, lastHeight) * 0.6) {
      rows.push([box]);
      rowCenter = center;
    } else {
      last.push(box);
    }
  }

  const runs: PdfLine[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.left - b.left);
    const heights = row.map((box) => box.bottom - box.top).sort((a, b) => a - b);
    const bottoms = row.map((box) => box.bottom).sort((a, b) => a - b);
    // 中文的字框是「一个字一格」，字号直接从格宽来（中文字正好一个字一个 em）；
    // 英文的字框量的是词宽，字号只能按框高估。一行统一字号，字才不会一跳一跳。
    const perChar = row
      .filter((box) => [...box.str].every((ch) => CJK_CHAR.test(ch)))
      .map((box) => (box.right - box.left) / Math.max(1, [...box.str].length))
      .sort((a, b) => a - b);
    const cjkShare = perChar.length / row.length;
    const fontSize =
      cjkShare >= 0.7 && perChar.length
        ? Math.max(1, perChar[Math.floor(perChar.length / 2)] * 1.02)
        : Math.max(1, heights[Math.floor(heights.length / 2)] * 0.96);
    const baseline = bottoms[Math.floor(bottoms.length / 2)] - fontSize * 0.15;
    // 中文常是一个字一个词框，挨着的字合并成一块（「完形填空」不该是四块），
    // 这样字距是整块摊，不会一个一个字被拉宽压到邻居身上
    const merged: { str: string; left: number; right: number }[] = [];
    for (const box of row) {
      const prev = merged[merged.length - 1];
      const bothCjk = prev && CJK_CHAR.test(prev.str.slice(-1)) && CJK_CHAR.test(box.str.slice(0, 1));
      const close = prev && box.left - prev.right < (box.bottom - box.top) * 0.32;
      if (prev && bothCjk && close) {
        prev.str += box.str;
        prev.right = Math.max(prev.right, box.right);
      } else {
        merged.push({ str: box.str, left: box.left, right: box.right });
      }
    }
    for (const run of merged) {
      runs.push({
        str: run.str,
        left: run.left,
        baseline,
        width: Math.max(1, run.right - run.left),
        fontSize,
      });
    }
  }
  return runs;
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
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [pages, setPages] = useState<PageEntry[]>([]);
  const [content, setContent] = useState<Record<number, PageContent>>({});
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [current, setCurrent] = useState(1);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [toolbar, setToolbar] = useState<SelectionState | null>(null);
  // 自己画的选区（每行一条，贴着原图上的字），浏览器的选区底色是透明的
  const [selRects, setSelRects] = useState<{ page: number; rect: HlRect }[]>([]);
  const [wordCard, setWordCard] = useState<WordState | null>(null);
  const [hlPop, setHlPop] = useState<{ anchor: Anchor; id: string } | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [prefs, setPrefs] = useState<Anchor | null>(null);
  const loadingRef = useRef<Set<number>>(new Set());
  const doneRef = useRef<Set<string>>(new Set());
  const linesCache = useRef<Map<number, PdfLine[]>>(new Map());
  const anchorRef = useRef<{ page: number; offset: number } | null>(null);
  const restoredScaleRef = useRef(0);
  const [ocr, setOcr] = useState<Record<number, OcrState>>({});
  const ocrRef = useRef<Set<number>>(new Set());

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

  // ---------------------------------------------------------------- 载入原件
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    setContent({});
    setPages([]);
    linesCache.current.clear();
    loadingRef.current.clear();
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
        const list: PageEntry[] = [];
        for (let i = 1; i <= loaded.numPages; i += 1) {
          const page = await loaded.getPage(i);
          const size = pageSize(page);
          list.push({ index: i - 1, page, width: size.width, height: size.height });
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

  // ------------------------------------------------------------ 可用宽度 / 缩放
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const scale = useMemo(() => {
    if (!pages.length || !width) return 0;
    const fit = Math.min(4, Math.max(0.2, (width - 96) / pages[0].width));
    return fit * zoom;
  }, [pages, width, zoom]);

  // -------------------------------------------------------------- 扫描件 OCR
  // 没有文字层的页（图片扫描）：把这一页按 2000 像素宽重画一次，交给主进程离线识别，
  // 识别出来的词按位置铺成一层透明文字，于是扫描件也能选中、查词、朗读、加高亮。
  // 页面上看到的仍然是 PDF 原样的那张图，不会被改写。

  const runOcr = useCallback(
    async (entry: PageEntry) => {
      if (ocrRef.current.has(entry.index)) return;
      ocrRef.current.add(entry.index);
      setOcr((prev) => ({
        ...prev,
        [entry.index]: { status: 'running', words: [], width: 0, height: 0 },
      }));
      try {
        const shot = await renderPageForOcr(entry.page, Number(settings.ocrWidth) || 2000);
        const blob: Blob | null = await new Promise((resolve) => shot.canvas.toBlob((b) => resolve(b), 'image/png'));
        if (!blob) throw new Error('页面位图生成失败');
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const result = await api.ocrPage({
          articleId: article.id,
          page: entry.index,
          image: bytes,
          width: shot.width,
          height: shot.height,
          lang: settings.ocrLang || 'eng',
        });
        if (result.error) throw new Error(result.error);
        const words = result.words || [];
        setOcr((prev) => ({
          ...prev,
          [entry.index]: {
            status: 'done',
            words,
            width: result.width || shot.width,
            height: result.height || shot.height,
          },
        }));
      } catch (err) {
        setOcr((prev) => ({
          ...prev,
          [entry.index]: { status: 'error', words: [], width: 0, height: 0, error: (err as Error).message },
        }));
      } finally {
        ocrRef.current.delete(entry.index);
      }
    },
    [article.id, settings.ocrLang, settings.ocrWidth]
  );

  // 换识别语言：丢掉这一轮的识别结果，可见页重新识一遍（主进程的缓存按语言分开存）
  const ocrLangRef = useRef(settings.ocrLang || 'eng');
  useEffect(() => {
    const next = settings.ocrLang || 'eng';
    if (ocrLangRef.current === next) return;
    ocrLangRef.current = next;
    setOcr({});
    ocrRef.current.clear();
    doneRef.current.clear();
  }, [settings.ocrLang]);


  // -------------------------------------------------------------- 单页内容
  const loadPage = useCallback(
    async (entry: PageEntry, force = false) => {
      const key = `${entry.index}@${scale}`;
      if (!force && (loadingRef.current.has(entry.index) || doneRef.current.has(key))) return;
      loadingRef.current.add(entry.index);
      try {
        let lines = linesCache.current.get(entry.index);
        if (!lines) {
          lines = await pageRuns(entry.page);
          linesCache.current.set(entry.index, lines);
        }
        // 每页都整页画出来：PDF 里长什么样就是什么样（字体、括号、横线、表格线都在）
        const rendered = await renderPageCanvas(entry.page, scale);
        const canvas: HTMLCanvasElement | undefined = rendered.canvas;
        doneRef.current.add(key);
        setContent((prev) => ({ ...prev, [entry.index]: { lines, canvas, canvasScale: scale } }));
        if (!lines.length) void runOcr(entry);
      } catch {
        // 单页失败不影响别的页
      } finally {
        loadingRef.current.delete(entry.index);
      }
    },
    [scale, runOcr]
  );

  // 缩小/放大后位图要按新尺寸重画（文字部分不用，按行重排即可）
  const keptRef = useRef(0);
  const scaleRef = useRef(scale);
  useEffect(() => {
    if (scaleRef.current === scale) return;
    scaleRef.current = scale;
    setContent((prev) => {
      const next: Record<number, PageContent> = {};
      for (const [key, value] of Object.entries(prev)) {
        next[Number(key)] = value.canvas ? { ...value, canvas: undefined, canvasScale: 0 } : value;
      }
      return next;
    });
    loadingRef.current.clear();
    doneRef.current.clear();
  }, [scale]);

  // 扫描件识别结果的指纹：识别完一页就变一次，用来触发下面的重贴
  const ocrSignature = useMemo(
    () =>
      Object.entries(ocr)
        .map(([page, state]) => `${page}:${state.status}:${state.words.length}`)
        .sort()
        .join('|'),
    [ocr]
  );

  useEffect(() => {
    if (!pages.length || !scale) return;
    const el = scrollRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const index = Number((entry.target as HTMLElement).dataset.page);
          const found = pages[index];
          if (found) void loadPage(found);
        }
      },
      { root: el, rootMargin: '900px 0px' }
    );
    el.querySelectorAll('.pdf-page').forEach((node) => io.observe(node));
    return () => io.disconnect();
  }, [pages, scale, loadPage]);


  // Ctrl + 滚轮缩放
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let last = 0;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const now = Date.now();
      if (now - last < 90) return;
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
    const host = el.getBoundingClientRect();
    let visible = 1;
    for (const node of el.querySelectorAll<HTMLElement>('.pdf-page')) {
      const rect = node.getBoundingClientRect();
      if (rect.bottom > host.top + host.height * 0.35) {
        visible = Number(node.dataset.page) + 1;
        break;
      }
    }
    setCurrent(visible);
    // 整页位图挺占内存：只留住当前页前后两页，滚远了就丢掉，滚回来再画（一页约 50ms）
    if (Math.abs(visible - 1 - keptRef.current) >= 2) {
      keptRef.current = visible - 1;
      setContent((prev) => {
        let changed = false;
        const next: Record<number, PageContent> = {};
        for (const [key, value] of Object.entries(prev)) {
          const index = Number(key);
          if (value.canvas && Math.abs(index - (visible - 1)) > 2) {
            next[index] = { ...value, canvas: undefined, canvasScale: 0 };
            changed = true;
          } else {
            next[index] = value;
          }
        }
        if (!changed) return prev;
        doneRef.current.clear();
        return next;
      });
    }
    // 记住「哪一页的哪个位置」贴在视口顶部：面板开关、缩放都会改变页面尺寸，
    // 靠这个锚点把阅读位置放回原处，否则一开翻译面板就跑别处去了
    for (const node of el.querySelectorAll<HTMLElement>('.pdf-page')) {
      const rect = node.getBoundingClientRect();
      if (rect.bottom > host.top + 1) {
        anchorRef.current = { page: Number(node.dataset.page), offset: rect.top - host.top };
        break;
      }
    }
    const rounded = Math.min(1, Math.max(0, Number(ratio.toFixed(4))));
    if (Math.abs(rounded - (article.progress || 0)) > 0.004) onPatch({ progress: rounded });
  };

  // 页面尺寸变了（窗口变窄、开了侧栏、缩放），把锚点那一行放回原处
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const anchor = anchorRef.current;
    if (!el || !anchor) return;
    if (restoredScaleRef.current === scale) return;
    restoredScaleRef.current = scale;
    const node = el.querySelector<HTMLElement>(`.pdf-page[data-page="${anchor.page}"]`);
    if (!node) return;
    const host = el.getBoundingClientRect();
    const rect = node.getBoundingClientRect();
    const delta = rect.top - host.top - anchor.offset;
    if (Math.abs(delta) > 1) el.scrollTop += delta;
  }, [scale, pages, content]);

  // ------------------------------------------------------------ 选区 / 高亮
  // 浏览器自己不画选区底色（.pdf-lines ::selection 是透明的），这里按「字占整块的比例」
  // 算出每一行的选框，贴着 PDF 原图上的字画出来，不会和底下的字错开成两层
  useEffect(() => {
    const sync = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || !selection.rangeCount) {
        setSelRects((prev) => (prev.length ? [] : prev));
        return;
      }
      const range = selection.getRangeAt(0);
      const host = scrollRef.current;
      if (!host) return;
      const next: { page: number; rect: HlRect }[] = [];
      for (const node of Array.from(host.querySelectorAll<HTMLElement>('.pdf-page'))) {
        let touches = false;
        try {
          touches = range.intersectsNode(node);
        } catch {
          touches = false;
        }
        if (!touches) continue;
        const pageRect = node.getBoundingClientRect();
        for (const rect of mergeRects(runRects(node, range, pageRect, String(scale)))) {
          next.push({ page: Number(node.dataset.page), rect });
        }
      }
      setSelRects(next);
    };
    document.addEventListener('selectionchange', sync);
    return () => document.removeEventListener('selectionchange', sync);
  }, [scale, content, ocrSignature]);

  const handleMouseUp = () => {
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
    const rects = mergeRects(runRects(pageEl, range, pageRect, String(scale)));
    const anchorRect = rects.length
      ? new DOMRect(
          pageRect.left + rects[0].x * pageRect.width,
          pageRect.top + rects[0].y * pageRect.height,
          rects[0].w * pageRect.width,
          rects[0].h * pageRect.height
        )
      : null;
    if (!rects.length || !anchorRect) {
      setToolbar(null);
      return;
    }
    const full = pageEl.querySelector<HTMLElement>('.pdf-lines')?.textContent || '';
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
  };

  const handleDoubleClick = () => {
    const selection = window.getSelection();
    const term = selection?.toString().trim();
    const rect = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
    if (!term || term.length > 40 || !rect) return;
    const pageEl = pageOfNode(selection?.anchorNode || null);
    const full = pageEl?.querySelector<HTMLElement>('.pdf-lines')?.textContent || '';
    const at = full.indexOf(term);
    setWordCard({
      anchor: anchorFromRect(rect),
      term,
      context: at >= 0 ? contextAround(full, at, at + term.length) : term,
    });
    setToolbar(null);
  };

  /** 点在高亮上（不是拖选）就弹出高亮卡片；短的那条优先 */
  const handleClick = (event: React.MouseEvent) => {
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) return;
    const target = event.target as HTMLElement;
    const pageEl = target.closest<HTMLElement>('.pdf-page');
    if (!pageEl) return;
    const pageRect = pageEl.getBoundingClientRect();
    const fx = (event.clientX - pageRect.left) / pageRect.width;
    const fy = (event.clientY - pageRect.top) / pageRect.height;
    const pageIndex = Number(pageEl.dataset.page);
    const hits: { hl: Highlight; rect: HlRect }[] = [];
    for (const hl of highlightsByPage.get(pageIndex) || []) {
      for (const rect of hl.rects || []) {
        if (fx >= rect.x && fx <= rect.x + rect.w && fy >= rect.y && fy <= rect.y + rect.h) {
          hits.push({ hl, rect });
          break;
        }
      }
    }
    if (!hits.length) return;
    hits.sort((a, b) => a.hl.text.length - b.hl.text.length);
    const best = hits[0];
    setHlPop({
      anchor: {
        x: pageRect.left + best.rect.x * pageRect.width,
        y: pageRect.top + best.rect.y * pageRect.height,
        w: best.rect.w * pageRect.width,
        h: best.rect.h * pageRect.height,
      },
      id: best.hl.id,
    });
    setToolbar(null);
    setWordCard(null);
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

  const favorite = (term: string, context: string) => {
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

  /**
   * 扫描件那一页的文字：OCR 出来的词按原位置摆成行。
   * 页面上只显示这些字（不显示扫描图），选中框、查词、朗读、高亮都作用在真文字上。
   */
  const ocrState = (entry: PageEntry) => ocr[entry.index];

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
            onClick={(e) =>
              setPrefs((prev) => (prev ? null : anchorFromRect((e.currentTarget as HTMLElement).getBoundingClientRect())))
            }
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
        className="reader-scroll pdf-scroll"
        ref={scrollRef}
        onScroll={handleScroll}
        onMouseUp={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onClick={handleClick}
      >
        {loading ? <div className="pdf-loading">正在打开 PDF…</div> : null}
        {error ? (
          <div className="pdf-error">
            <h3>打不开这份 PDF</h3>
            <p>{error}</p>
          </div>
        ) : null}
        <div className="pdf-stack">
          {pages.map((entry) => {
            const pageWidth = entry.width * scale;
            const pageHeight = entry.height * scale;
            const state = content[entry.index];
            const lines = state?.lines || [];
            const scanned = ocr[entry.index];
            // 扫描件：识别出来的词当正文；一个词都没有时下面会退回位图
            const textLines = lines.length
              ? lines
              : scanned?.status === 'done' && scanned.width > 0
                ? ocrRuns(scanned.words, entry.width / scanned.width)
                : [];
            const marks = highlightsByPage.get(entry.index) || [];
            return (
              <div
                className="pdf-page"
                key={entry.index}
                data-page={entry.index}
                style={{ width: pageWidth, height: pageHeight }}
              >
                {state?.canvas ? (
                  <div
                    className="pdf-canvas"
                    ref={(node) => {
                      if (!node) return;
                      node.replaceChildren(state.canvas as HTMLCanvasElement);
                    }}
                  />
                ) : null}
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
                      />
                    ))
                  )}
                </div>
                <div className="pdf-sel-layer">
                  {selRects
                    .filter((item) => item.page === entry.index)
                    .map((item, i) => (
                      <div
                        key={`sel-${i}`}
                        className="pdf-sel"
                        style={{
                          left: `${item.rect.x * 100}%`,
                          top: `${item.rect.y * 100}%`,
                          width: `${item.rect.w * 100}%`,
                          height: `${item.rect.h * 100}%`,
                        }}
                      />
                    ))}
                </div>
                <div className="pdf-lines">
                  {textLines.map((line, i) => {
                    const fontSize = line.fontSize * scale;
                    const top = line.baseline * scale - baselineOffset(fontSize, PDF_FONT);
                    return (
                      <Fragment key={`${entry.index}-${i}`}>
                        <span
                          className="pdf-run"
                          data-w={Math.round(line.width * scale)}
                          style={{
                            left: line.left * scale,
                            top,
                            fontSize,
                          }}
                        >
                          {line.str}
                        </span>
                        {/* 块与块之间补一个不可见的分隔：只有真该有空格的地方才补，
                            中文与中文之间不补，选中复制出来才不会变成「绝 密 ★ 启 用 前」 */}
                        {sepAfter(textLines, i) ? (
                          <span className="pdf-gap" aria-hidden="true">
                            {'\u00A0'}
                          </span>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </div>
                {!textLines.length && scanned?.status === 'running' ? (
                  <div className="pdf-ocr-badge">正在识别这一页的文字…</div>
                ) : null}
                {!textLines.length && scanned?.status === 'error' ? (
                  <div className="pdf-ocr-badge is-error">识别失败：{scanned.error}</div>
                ) : null}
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
            <div className="pref-row">
              <span>扫描件识字</span>
              <div className="segmented pref-seg">
                <button
                  className={(settings.ocrLang || 'eng') === 'eng' ? 'is-active' : ''}
                  onClick={() => onSettingsChange({ ocrLang: 'eng' })}
                >
                  英文
                </button>
                <button
                  className={settings.ocrLang === 'eng+chi_sim' ? 'is-active' : ''}
                  onClick={() => onSettingsChange({ ocrLang: 'eng+chi_sim' })}
                >
                  中英
                </button>
              </div>
            </div>
            <div className="pref-hint">扫描页不显示扫描图，只按原来的位置显示文字（排版照旧，没有纸面和脏点）；中文卷子把这里换成「中英」更准，切换后这一页会重新识别</div>
            <div className="prefs-foot">
              <button className="btn btn-sm" onClick={() => setZoom(1)}>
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
                favorite(toolbar.text, toolbar.context);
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
                favorite(activeHl.text, activeHl.text);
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

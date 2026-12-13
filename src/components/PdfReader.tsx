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
  pageHasImages,
  pageImageCoverage,
  pageLines,
  pageRuns,
  pageSize,
  renderPageCanvas,
  renderPageForOcr,
  type PdfDoc,
  type PdfLine,
  type PdfPage,
} from '../lib/pdf';
import { speak } from '../lib/speech';
import { linesToDocument, wordsToLines, type OcrLine } from '../lib/ocrText';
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
interface ConvertState {
  phase: 'idle' | 'running' | 'done' | 'error';
  done: number;
  total: number;
  error?: string;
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
  const [wordCard, setWordCard] = useState<WordState | null>(null);
  const [hlPop, setHlPop] = useState<{ anchor: Anchor; id: string } | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [prefs, setPrefs] = useState<Anchor | null>(null);
  const loadingRef = useRef<Set<number>>(new Set());
  const doneRef = useRef<Set<string>>(new Set());
  const linesCache = useRef<Map<number, PdfLine[]>>(new Map());
  const imageCache = useRef<Map<number, boolean>>(new Map());
  const anchorRef = useRef<{ page: number; offset: number } | null>(null);
  const restoredScaleRef = useRef(0);
  const [ocr, setOcr] = useState<Record<number, OcrState>>({});
  const ocrRef = useRef<Set<number>>(new Set());
  const cancelledRef = useRef(false);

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
    imageCache.current.clear();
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
  // 没有文字层的页：把这一页按 2000 像素宽重画一次，交给主进程离线识别。
  // 识别出来的词直接当正文显示（不显示扫描图），所以扫描件也能选中、查词、朗读、加高亮。
  // 一个字都没认出来（或者识别失败）才退回显示扫描图，免得整页空白。
  const showScanImage = useCallback(async (entry: PageEntry) => {
    try {
      const rendered = await renderPageCanvas(entry.page, scaleRef.current, []);
      setContent((prev) => ({
        ...prev,
        [entry.index]: { lines: prev[entry.index]?.lines || [], canvas: rendered.canvas, canvasScale: scaleRef.current },
      }));
    } catch {
      // 位图也画不出来就留着空白页
    }
  }, []);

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
        if (!words.length) void showScanImage(entry);
      } catch (err) {
        setOcr((prev) => ({
          ...prev,
          [entry.index]: { status: 'error', words: [], width: 0, height: 0, error: (err as Error).message },
        }));
        void showScanImage(entry);
      } finally {
        ocrRef.current.delete(entry.index);
      }
    },
    [article.id, settings.ocrLang, settings.ocrWidth, showScanImage]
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

  // ---------------------------------------------------- 整本扫描件 → 正文
  // 整本都没有文字层（扫描件）就不再按原版面放字，直接把每一页识出来，
  // 归成一行行、拼成一段段正文，然后把这篇改成「文本文章」——阅读页就是普通正文了。
  const convertRef = useRef(false);
  const [convert, setConvert] = useState<ConvertState>({ phase: 'idle', done: 0, total: 0 });

  const convertScan = useCallback(
    async (entries: PageEntry[]) => {
      if (convertRef.current) return;
      convertRef.current = true;
      setConvert({ phase: 'running', done: 0, total: entries.length });
      const lang = settings.ocrLang || 'eng';
      const perPage: OcrLine[][] = new Array(entries.length).fill(null as unknown as OcrLine[]);
      let next = 0;
      let done = 0;
      try {
        const feed = async () => {
          for (;;) {
            const index = next;
            next += 1;
            if (index >= entries.length || cancelledRef.current) return;
            const entry = entries[index];
            const runs = linesCache.current.get(entry.index) || (await pageRuns(entry.page));
            linesCache.current.set(entry.index, runs);
            if (runs.length) {
              // 扫描件带了文字层（很多试卷就是这样）：文字层就是现成的正文，不用再识字
              const textRows = await pageLines(entry.page);
              perPage[index] = textRows.map((row) => ({
                text: row.str,
                left: row.left,
                right: row.left + row.width,
                top: row.baseline - row.fontSize * 0.8,
                bottom: row.baseline + row.fontSize * 0.25,
              }));
            } else {
              const shot = await renderPageForOcr(entry.page, Math.min(1600, Number(settings.ocrWidth) || 1600));
              const blob: Blob | null = await new Promise((resolve) => shot.canvas.toBlob((b) => resolve(b), 'image/png'));
              if (!blob) throw new Error('页面位图生成失败');
              const result = await api.ocrPage({
                articleId: article.id,
                page: entry.index,
                image: new Uint8Array(await blob.arrayBuffer()),
                width: shot.width,
                height: shot.height,
                lang,
              });
              if (result.error) throw new Error(result.error);
              perPage[index] = wordsToLines(result.words || []);
            }
            done += 1;
            setConvert({ phase: 'running', done, total: entries.length });
          }
        };
        // 两条线一起认（主进程也配了两个引擎），整本几十页时能快一倍
        await Promise.all([feed(), feed()]);
        const document = linesToDocument(perPage);
        if (!document.paragraphs.length) throw new Error('这一份扫描件没认出文字');
        setConvert({ phase: 'done', done: entries.length, total: entries.length });
        const hasTranslation = document.translations.some((text) => text.length > 0);
        onPatch({
          paragraphs: document.paragraphs,
          translations: hasTranslation ? document.translations : undefined,
          kind: 'text',
          // 已经变成普通文章了，「共 N 页」这种 PDF 的痕迹不再留着
          pages: 0,
          title: article.title.replace(/\.pdf$/i, ''),
        });
      } catch (err) {
        setConvert({ phase: 'error', done: 0, total: entries.length, error: (err as Error).message });
        convertRef.current = false;
      }
    },
    [article.id, article.title, onPatch, settings.ocrLang, settings.ocrWidth]
  );

  // 扫描件（整页是图片，哪怕上面盖了一层看不见的文字）整本转成正文，不再显示扫描图
  useEffect(() => {
    if (!pages.length || convertRef.current || article.kind !== 'pdf') return;
    let cancelled = false;
    cancelledRef.current = false;
    (async () => {
      const step = Math.max(1, Math.floor(pages.length / 6));
      const sample = pages.filter((_, index) => index % step === 0).slice(0, 6);
      try {
        const covers = await Promise.all(sample.map((entry) => pageImageCoverage(entry.page)));
        if (cancelled) return;
        const scans = covers.filter((cover) => cover >= 0.72).length;
        if (scans / sample.length < 0.6) return;
        void convertScan(pages);
      } catch {
        // 抽查失败就当普通 PDF 处理
      }
    })();
    return () => {
      cancelled = true;
      cancelledRef.current = true;
    };
  }, [pages, convertScan, article.kind]);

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
        let images = imageCache.current.get(entry.index);
        if (images === undefined) {
          images = lines.length ? await pageHasImages(entry.page) : true;
          imageCache.current.set(entry.index, images);
        }
        let canvas: HTMLCanvasElement | undefined;
        // 扫描件（没有文字层）不画扫描图：等识别出文字，直接把文字当正文显示
        if (lines.length && images) {
          const rendered = await renderPageCanvas(entry.page, scale, lines);
          canvas = rendered.canvas;
        }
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

  // 每一块文字都摆回 PDF 给的位置，横向也贴回 PDF 给的原宽度：
  // 位置是准的，宽度差多少就只把这一块横向缩一点点（字形略宽略窄，看不出走样），
  // 这样块与块之间不会出现被撑开的缝，整页跟原 PDF 的版面一一对上。
  useLayoutEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    for (const span of Array.from(root.querySelectorAll<HTMLElement>('.pdf-run'))) {
      span.style.transform = '';
      span.style.wordSpacing = '';
      span.style.letterSpacing = '';
      const target = Number(span.dataset.w || 0);
      if (!(target > 1)) continue;
      const natural = span.getBoundingClientRect().width;
      if (!(natural > 1)) continue;
      const ratio = target / natural;
      if (Math.abs(ratio - 1) < 0.006) continue;
      const text = span.textContent || '';
      const chars = [...text];
      const cjkCount = chars.filter((ch) => CJK_CHAR.test(ch)).length;
      const latinCount = chars.length - cjkCount;
      const fontSize = parseFloat(span.style.fontSize) || 16;
      // 纯中文块（含加宽字距的标题）：摊成字距，字形不变形，也不会挤到邻居身上
      if (cjkCount >= 2 && latinCount === 0) {
        const perChar = (target - natural) / chars.length;
        if (Math.abs(perChar) <= fontSize * 0.6) {
          span.style.letterSpacing = `${perChar}px`;
          continue;
        }
      }
      const clamped = Math.max(0.72, Math.min(1.3, ratio));
      span.style.transform = `scaleX(${clamped})`;
    }
    // 扫描件的文字是识别完才来的，识别结果变了也要重贴一次
  }, [content, scale, ocrSignature]);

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
    const rects: HlRect[] = [];
    let anchorRect: DOMRect | null = null;
    // 扫描件上每个词是一个固定框，直接用这些框拼出高亮（按行合并成整条），
    // 比浏览器给的碎矩形干净，也更贴合识别出来的字
    const ocrWords = Array.from(pageEl.querySelectorAll<HTMLElement>('.pdf-run-ocr'));
    if (ocrWords.length) {
      const boxes = ocrWords
        .filter((el) => {
          try {
            return range.intersectsNode(el);
          } catch {
            return false;
          }
        })
        .map((el) => el.getBoundingClientRect())
        .filter((box) => box.width > 0.5 && box.height > 0.5);
      boxes.sort((a, b) => a.top - b.top || a.left - b.left);
      const lines: { top: number; bottom: number; left: number; right: number }[] = [];
      for (const box of boxes) {
        // 竖直方向重叠过半就算同一行（OCR 给的字框高低不齐）
        const line = lines.find((item) => {
          const overlap = Math.min(item.bottom, box.bottom) - Math.max(item.top, box.top);
          return overlap > Math.min(item.bottom - item.top, box.height) * 0.5;
        });
        if (line) {
          line.left = Math.min(line.left, box.left);
          line.right = Math.max(line.right, box.right);
          line.top = Math.min(line.top, box.top);
          line.bottom = Math.max(line.bottom, box.bottom);
        } else {
          lines.push({ top: box.top, bottom: box.bottom, left: box.left, right: box.right });
        }
      }
      for (const line of lines) {
        const box = new DOMRect(line.left, line.top, line.right - line.left, line.bottom - line.top);
        rects.push(rectToFraction(box, pageRect));
        if (!anchorRect) anchorRect = box;
      }
    } else {
      for (const clientRect of Array.from(range.getClientRects())) {
        if (clientRect.width < 1 || clientRect.height < 1) continue;
        if (clientRect.bottom < pageRect.top || clientRect.top > pageRect.bottom) continue;
        const next = rectToFraction(clientRect, pageRect);
        // 同一行有时会返回两条几乎重合的矩形，去掉重复的那条
        const duplicate = rects.some(
          (rect) =>
            Math.abs(rect.y - next.y) * pageRect.height <= 2 &&
            Math.abs(rect.x - next.x) * pageRect.width <= 2 &&
            Math.abs(rect.w - next.w) * pageRect.width <= 3
        );
        if (duplicate) continue;
        rects.push(next);
        if (!anchorRect) anchorRect = clientRect;
      }
    }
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
        {convert.phase === 'running' ? (
          <div className="pdf-convert">
            <div className="pdf-convert-text">
              这是扫描件，正在把整本识别成正文（{convert.done}/{convert.total} 页）…
            </div>
            <div className="pdf-convert-track">
              <div
                className="pdf-convert-fill"
                style={{ width: `${Math.round((convert.done / Math.max(1, convert.total)) * 100)}%` }}
              />
            </div>
          </div>
        ) : null}
        {convert.phase === 'error' ? (
          <div className="pdf-convert is-error">
            转成正文失败：{convert.error}
            <span className="pdf-convert-hint">（还能按页看识别出来的文字）</span>
          </div>
        ) : null}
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
            const isOcrText = !lines.length && textLines.length > 0;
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
                <div className="pdf-lines">
                  {textLines.map((line, i) => {
                    const fontSize = line.fontSize * scale;
                    const top = line.baseline * scale - baselineOffset(fontSize, PDF_FONT);
                    return (
                      <Fragment key={`${entry.index}-${i}`}>
                        <span
                          className={`pdf-run${isOcrText ? ' pdf-run-ocr' : ''}`}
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
            <div className="pref-hint">扫描件（图片版 PDF）会整本在本地识字、直接转成正文；中文卷子换成「中英」更准。切换后当前页会重新识别一遍</div>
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

import * as pdfjs from 'pdfjs-dist';
// 用 blob URL 注册 worker：打包后页面是 file://，直接指向 file:// 的 worker 会被拦，
// 内联成 blob 就与页面同源了。只有第一次打开 PDF 时才会创建。
import workerSource from 'pdfjs-dist/build/pdf.worker.min.js?raw';
import { api } from './api';

export type PdfDoc = pdfjs.PDFDocumentProxy;
export type PdfPage = pdfjs.PDFPageProxy;

const OPS = pdfjs.OPS as unknown as Record<string, number>;

let workerReady = false;

function ensureWorker() {
  if (workerReady) return;
  try {
    const blob = new Blob([workerSource], { type: 'text/javascript' });
    pdfjs.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
  } catch {
    pdfjs.GlobalWorkerOptions.workerSrc = '';
  }
  workerReady = true;
}

/**
 * 中文 PDF 常用 CID 字体，得靠 CMap 才能把字形码翻成文字；拿不到 CMap 会整页一个字都读不出来
 * （看着像扫描件，其实是缺字典）。CMap 和标准字体都从主进程的 asar 里按需取，不用走网络。
 */
class IpcCMapReader {
  async fetch(data: { name: string }) {
    const bytes = await api.pdfAsset({ kind: 'cmaps', name: data.name });
    if (!bytes) throw new Error(`缺少 CMap：${data.name}`);
    // compressionType 1 = 二进制打包的 .bcmap
    return { cMapData: bytes, compressionType: 1 };
  }
}

class IpcStandardFontReader {
  async fetch(data: { filename: string }) {
    const bytes = await api.pdfAsset({ kind: 'standard_fonts', name: data.filename });
    if (!bytes) throw new Error(`缺少标准字体：${data.filename}`);
    return bytes;
  }
}

export async function openPdf(data: Uint8Array): Promise<PdfDoc> {
  ensureWorker();
  return pdfjs.getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: true,
    CMapReaderFactory: IpcCMapReader as never,
    StandardFontDataFactory: IpcStandardFontReader as never,
  }).promise;
}

export function pageSize(page: PdfPage): { width: number; height: number } {
  const viewport = page.getViewport({ scale: 1 });
  return { width: viewport.width, height: viewport.height };
}

/** 一行文字（坐标都是 PDF 页面单位，缩放时整体乘系数即可） */
export interface PdfLine {
  str: string;
  left: number;
  /** 基线纵坐标（从页面顶部算起） */
  baseline: number;
  /** 这一行原本占的宽度 */
  width: number;
  fontSize: number;
}

interface Piece {
  str: string;
  left: number;
  baseline: number;
  width: number;
  fontSize: number;
}

/** 中日韩字符：这些字之间本来就能紧排，不要靠补空格拉开（会把词切碎） */
const CJK = /[\u2E80-\u9FFF\u3000-\u303F\uF900-\uFAFF\uFF00-\uFFEF]/;

function isCjkChar(ch: string | undefined): boolean {
  return Boolean(ch) && CJK.test(ch as string);
}

/** 中文字与中文字之间的空格：PDF 里多是加宽字距排的，收掉后靠字距补回来 */
const CJK_GAP =
  /([\u2E80-\u9FFF\u3000-\u303F\uF900-\uFAFF\uFF00-\uFFEF])[ \t]+(?=[\u2E80-\u9FFF\u3000-\u303F\uF900-\uFAFF\uFF00-\uFFEF])/g;

/**
 * 把一页的文字块读出来。PDF 里的文字是一次次「画一段字」落上去的，
 * 这里一块就是一次，位置和宽度都按 PDF 给的。
 */
async function collectPieces(page: PdfPage): Promise<Piece[]> {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const pieces: Piece[] = [];

  for (const raw of content.items) {
    const item = raw as {
      str?: string;
      transform?: number[];
      width?: number;
      height?: number;
    };
    if (!item.str || !item.transform) continue;
    if (!item.str.trim()) {
      // 纯空格块：留着会影响换算，直接丢掉（空格由水平间距补）
      continue;
    }
    const tx = pdfjs.Util.transform(viewport.transform, item.transform);
    const fontSize = Math.hypot(tx[0], tx[1]);
    if (!fontSize || fontSize < 2) continue;
    pieces.push({
      str: item.str.replace(/\s+/g, ' '),
      left: tx[4],
      baseline: tx[5],
      width: Math.max(1, (item.width || 0) * viewport.scale),
      fontSize,
    });
  }
  return pieces;
}

/**
 * 一页的「文字块」：每块保留 PDF 给的原位置、原宽度，渲染时一块一块摆回原位。
 * 不拼行、不做两端对齐 —— 卷子上的题号、选项、分栏都待在自己该在的地方，
 * 也就不会出现把词距撑开一大截那种走样。字宽对不上时只对单块做很小的横向缩放。
 */
export async function pageRuns(page: PdfPage): Promise<PdfLine[]> {
  const pieces = await collectPieces(page);
  if (!pieces.length) return [];
  const viewport = page.getViewport({ scale: 1 });
  const runs: PdfLine[] = [];
  for (const piece of pieces) {
    const raw = piece.str;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    // 去掉首尾空格后，宽度按字符比例收一下（PDF 给的宽度是含空格的总宽）；
    // 中文字之间的空格一并收掉，渲染时用字距补回原宽度，取词不会带碎空格
    const cleaned = trimmed.replace(CJK_GAP, '$1');
    const ratio = raw.length ? cleaned.length / raw.length : 1;
    runs.push({
      str: cleaned,
      left: piece.left,
      baseline: piece.baseline,
      width: Math.max(1, piece.width * ratio),
      fontSize: piece.fontSize,
    });
  }
  return orderIntoColumns(runs, viewport.width);
}

/**
 * 把一页的文字按行归并。PDF 里的文字是一段段画的，直接照抄会出现一堆碎块，
 * 按基线聚成行、再按水平间距补空格，才是能排版的一行行字。
 */
export async function pageLines(page: PdfPage): Promise<PdfLine[]> {
  const viewport = page.getViewport({ scale: 1 });
  const pieces = await collectPieces(page);

  if (!pieces.length) return [];

  pieces.sort((a, b) => a.baseline - b.baseline || a.left - b.left);

  // 按基线聚行
  const rows: Piece[][] = [];
  for (const piece of pieces) {
    const row = rows[rows.length - 1];
    if (row) {
      const last = row[row.length - 1];
      const tolerance = Math.max(1.2, Math.min(last.fontSize, piece.fontSize) * 0.45);
      if (Math.abs(piece.baseline - last.baseline) <= tolerance) {
        row.push(piece);
        continue;
      }
    }
    rows.push([piece]);
  }

  const lines: PdfLine[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.left - b.left);
    let current: Piece[] = [];
    const flush = () => {
      if (!current.length) return;
      let str = '';
      for (let i = 0; i < current.length; i += 1) {
        const piece = current[i];
        if (i > 0) {
          const prev = current[i - 1];
          const gap = piece.left - (prev.left + prev.width);
          const endsCjk = isCjkChar(str.slice(-1));
          const startsCjk = isCjkChar(piece.str[0]);
          const needSpace =
            !endsCjk &&
            !startsCjk &&
            !/\s$/.test(str) &&
            !/^\s/.test(piece.str) &&
            gap > Math.min(prev.fontSize, piece.fontSize) * 0.12;
          if (needSpace) str += ' ';
        }
        str += piece.str;
      }
      const first = current[0];
      const last = current[current.length - 1];
      const fontSize = Math.max(...current.map((p) => p.fontSize));
      lines.push({
        // PDF 里常见的「2020年 全 国 硕 士」这种加宽字距，字间空格要收掉：
        // 排版时用字距补回来，取词、翻译、复制才不会带着一堆碎空格
        str: str
          .trim()
          .replace(
            /([\u2E80-\u9FFF\u3000-\u303F\uF900-\uFAFF\uFF00-\uFFEF])[ \t]+(?=[\u2E80-\u9FFF\u3000-\u303F\uF900-\uFAFF\uFF00-\uFFEF])/g,
            '$1'
          ),
        left: first.left,
        baseline: first.baseline,
        width: Math.max(1, last.left + last.width - first.left),
        fontSize,
      });
      current = [];
    };
    for (const piece of row) {
      if (current.length) {
        const prev = current[current.length - 1];
        const gap = piece.left - (prev.left + prev.width);
        // 横向跳太远，说明是另一栏或另一个表格格，另起一段
        if (gap > Math.max(prev.fontSize, piece.fontSize) * 2.4) flush();
      }
      current.push(piece);
    }
    flush();
  }

  return orderIntoColumns(lines.filter((line) => line.str.length > 0), viewport.width);
}

/**
 * 把文字块按栏排好：先左栏到底，再右栏。
 * 页面是绝对定位的，DOM 顺序不影响排版，但会影响「拖选一段」时拿到的文字——
 * 两栏的卷子上，左栏第 1 行到第 3 行中间夹着右栏的行，选中就会把右栏的字也算进去。
 */
function orderIntoColumns<T extends { left: number; baseline: number; width: number; fontSize?: number }>(
  items: T[],
  pageWidth: number
): T[] {
  const lines = items;
  if (lines.length < 2) return lines;

  // PDF 里同一行的基线常常差着零点几：先按容差归成行，再在行内从左往右排。
  // 不这么做的话，「2020」被拆成的几块会有一块排到行尾，复制出来就是乱的。
  const byBaseline = [...lines].sort((a, b) => a.baseline - b.baseline);
  const rowOf = new Map<T, number>();
  let rowIndex = -1;
  let rowBaseline = Number.NaN;
  for (const item of byBaseline) {
    const tolerance = Math.max(1.2, (item.fontSize ?? 10) * 0.45);
    if (!Number.isFinite(rowBaseline) || Math.abs(item.baseline - rowBaseline) > tolerance) {
      rowIndex += 1;
      rowBaseline = item.baseline;
    }
    rowOf.set(item, rowIndex);
  }
  const cmp = (a: T, b: T) => (rowOf.get(a) ?? 0) - (rowOf.get(b) ?? 0) || a.left - b.left;
  const ordered = [...lines].sort(cmp);

  const minLeft = Math.min(...ordered.map((line) => line.left));
  const maxRight = Math.max(...ordered.map((line) => line.left + line.width));
  const span = maxRight - minLeft;
  if (span < pageWidth * 0.3) return ordered;

  // 在 x 方向数一下每一条竖直带被多少行盖住，找最宽的那条「空白带」当栏缝
  const bins = 240;
  const cover = new Array(bins).fill(0);
  for (const line of ordered) {
    const from = Math.max(0, Math.floor(((line.left - minLeft) / span) * bins));
    const to = Math.min(bins - 1, Math.ceil(((line.left + line.width - minLeft) / span) * bins) - 1);
    for (let i = from; i <= to; i += 1) cover[i] += 1;
  }
  let bestStart = -1;
  let bestLength = 0;
  let runStart = -1;
  for (let i = 0; i < bins; i += 1) {
    if (cover[i] === 0) {
      if (runStart < 0) runStart = i;
      const length = i - runStart + 1;
      if (length > bestLength) {
        bestLength = length;
        bestStart = runStart;
      }
    } else {
      runStart = -1;
    }
  }
  // 栏缝至少要有页面宽度的 6%，否则就当单栏处理
  const gutterWidth = (bestLength / bins) * span;
  if (bestStart < 0 || gutterWidth < pageWidth * 0.06) return ordered;
  const split = minLeft + ((bestStart + bestLength / 2) / bins) * span;
  const left: T[] = [];
  const right: T[] = [];
  for (const line of ordered) {
    const crosses = line.left < split && line.left + line.width > split;
    if (crosses || line.left + line.width / 2 <= split) left.push(line);
    else right.push(line);
  }
  return [...left.sort(cmp), ...right.sort(cmp)];
}

const IMAGE_OPS = new Set([
  'paintImageXObject',
  'paintImageXObjectRepeat',
  'paintInlineImageXObject',
  'paintJpegXObject',
  'paintImageMaskXObject',
  'paintImageMaskXObjectGroup',
  'paintImageMaskXObjectRepeat',
]);

/**
 * 这一页被位图占了多少（0~1）。
 * 扫描件是「一整页一张图 + 一层看不见的 OCR 文字」，这种页面在阅读页里
 * 看着就是扫描件本身；量出图片覆盖面积就知道该不该把它整本转成正文。
 */
export async function pageImageCoverage(page: PdfPage): Promise<number> {
  try {
    const { fnArray, argsArray } = await page.getOperatorList();
    const view = page.view as number[];
    const pageArea = Math.abs((view[2] - view[0]) * (view[3] - view[1])) || 1;
    const imageCodes = new Set(
      [...IMAGE_OPS].map((name) => OPS[name]).filter((code) => typeof code === 'number')
    );
    const transformCode = OPS.transform;
    const saveCode = OPS.save;
    const restoreCode = OPS.restore;
    const identity = () => [1, 0, 0, 1, 0, 0];
    const multiply = (m: number[], n: number[]) => [
      m[0] * n[0] + m[2] * n[1],
      m[1] * n[0] + m[3] * n[1],
      m[0] * n[2] + m[2] * n[3],
      m[1] * n[2] + m[3] * n[3],
      m[0] * n[4] + m[2] * n[5] + m[4],
      m[1] * n[4] + m[3] * n[5] + m[5],
    ];
    let ctm = identity();
    const stack: number[][] = [];
    let covered = 0;
    for (let i = 0; i < fnArray.length; i += 1) {
      const fn = fnArray[i];
      const args = argsArray[i] as unknown[];
      if (fn === saveCode) {
        stack.push(ctm);
      } else if (fn === restoreCode) {
        ctm = stack.pop() || identity();
      } else if (fn === transformCode) {
        ctm = multiply(ctm, args as number[]);
      } else if (imageCodes.has(fn)) {
        // 图片画在单位正方形里，乘上当前变换就是它在页面上的框
        const x0 = ctm[4];
        const y0 = ctm[5];
        const x1 = ctm[0] + ctm[2] + ctm[4];
        const y1 = ctm[1] + ctm[3] + ctm[5];
        const width = Math.abs(x1 - x0);
        const height = Math.abs(y1 - y0);
        covered += (width * height) / pageArea;
      }
    }
    return Math.max(0, Math.min(1, covered));
  } catch {
    return 0;
  }
}

/** 这一页有没有图片（有的话位图底子要留着，图不能丢） */
export async function pageHasImages(page: PdfPage): Promise<boolean> {
  try {
    const ops = await page.getOperatorList();
    const imageOps = new Set(
      [
        'paintImageXObject',
        'paintImageXObjectRepeat',
        'paintInlineImageXObject',
        'paintImageMaskXObject',
        'paintImageMaskXObjectGroup',
        'paintImageMaskXObjectRepeat',
        'paintJpegXObject',
        'paintSolidColorImageMask',
      ]
        .map((name) => OPS[name])
        .filter((value): value is number => typeof value === 'number')
    );
    return ops.fnArray.some((fn) => imageOps.has(fn));
  } catch {
    return false;
  }
}

/**
 * 位图兜底：扫描件（没有文字层）只能整页画出来；
 * 有插图的页面也画一层，但把文字处用背景色抹掉，免得跟上面的真文字叠出重影。
 */
export async function renderPageCanvas(
  page: PdfPage,
  scale: number,
  eraseLines: PdfLine[] = []
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const viewport = page.getViewport({ scale });
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width * dpr);
  canvas.height = Math.round(viewport.height * dpr);
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas, width: viewport.width, height: viewport.height };
  await page.render({
    canvasContext: ctx,
    viewport,
    transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0],
  }).promise;

  if (eraseLines.length) {
    // 采样页面底色，把 PDF 画出来的字盖掉（图上还有记号、表格线，不能整页丢）
    const sample = (x: number, y: number) => {
      const data = ctx.getImageData(
        Math.max(0, Math.min(canvas.width - 1, Math.round(x * dpr))),
        Math.max(0, Math.min(canvas.height - 1, Math.round(y * dpr))),
        1,
        1
      ).data;
      return [data[0], data[1], data[2]] as const;
    };
    const corners = [
      sample(4, 4),
      sample(viewport.width - 5, 4),
      sample(4, viewport.height - 5),
      sample(viewport.width - 5, viewport.height - 5),
    ];
    const bg = `rgb(${Math.round(corners.reduce((s, c) => s + c[0], 0) / 4)},${Math.round(
      corners.reduce((s, c) => s + c[1], 0) / 4
    )},${Math.round(corners.reduce((s, c) => s + c[2], 0) / 4)})`;
    ctx.save();
    // 渲染时用过 dpr 变换，抹字必须回到设备像素坐标系，否则会抹到别处
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = bg;
    for (const line of eraseLines) {
      const top = (line.baseline - line.fontSize * 0.92) * scale;
      const height = line.fontSize * 1.18 * scale;
      ctx.fillRect(
        Math.max(0, line.left * scale - 1) * dpr,
        Math.max(0, top - 1) * dpr,
        (line.width * scale + 4) * dpr,
        (height + 2) * dpr
      );
    }
    ctx.restore();
  }

  return { canvas, width: viewport.width, height: viewport.height };
}

/**
 * 扫描件要 OCR，位图得比屏幕上的清楚。这里单独按固定宽度重画一次（纵向不超过 2600 像素），
 * 识别出来的坐标换算回 PDF 单位时用 width 做比例。
 */
export async function renderPageForOcr(
  page: PdfPage,
  targetWidth = 2000
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number; scale: number }> {
  const base = page.getViewport({ scale: 1 });
  const wanted = Math.min(2600 / base.height, Math.max(1, targetWidth / base.width));
  const viewport = page.getViewport({ scale: wanted });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas, width: canvas.width, height: canvas.height, scale: wanted };
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return { canvas, width: canvas.width, height: canvas.height, scale: wanted };
}

/** 用当前字体量一次「基线到行盒顶部」的距离，保证文字落在 PDF 的基线上 */
let metricCtx: CanvasRenderingContext2D | null = null;

export function baselineOffset(fontSize: number, fontFamily: string): number {
  if (!metricCtx) {
    const canvas = document.createElement('canvas');
    metricCtx = canvas.getContext('2d');
  }
  if (!metricCtx) return fontSize * 0.8;
  metricCtx.font = `${fontSize}px ${fontFamily}`;
  const metrics = metricCtx.measureText('Hg');
  const ascent = metrics.fontBoundingBoxAscent ?? fontSize * 0.8;
  const descent = metrics.fontBoundingBoxDescent ?? fontSize * 0.2;
  // line-height: 1 时，半个行距 + 上沿就是基线位置
  return (fontSize - (ascent + descent)) / 2 + ascent;
}

// 调试用：探针里能直接摸到解析函数（打包后也不影响功能）
if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__marginPdf = {
    openPdf,
    pageLines,
    pageRuns,
    pageSize,
    pageImageCoverage,
  };
}
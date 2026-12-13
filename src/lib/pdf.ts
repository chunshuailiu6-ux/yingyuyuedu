import * as pdfjs from 'pdfjs-dist';
// 用 blob URL 注册 worker：打包后页面是 file://，直接指向 file:// 的 worker 会被拦，
// 内联成 blob 就与页面同源了。只有第一次打开 PDF 时才会创建。
import workerSource from 'pdfjs-dist/build/pdf.worker.min.js?raw';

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

export async function openPdf(data: Uint8Array): Promise<PdfDoc> {
  ensureWorker();
  return pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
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

/**
 * 把一页的文字按行归并。PDF 里的文字是一段段画的，直接照抄会出现一堆碎块，
 * 按基线聚成行、再按水平间距补空格，才是能排版的一行行字。
 */
export async function pageLines(page: PdfPage): Promise<PdfLine[]> {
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
          const needSpace = !/\s$/.test(str) && !/^\s/.test(piece.str) && gap > Math.min(prev.fontSize, piece.fontSize) * 0.12;
          if (needSpace) str += ' ';
        }
        str += piece.str;
      }
      const first = current[0];
      const last = current[current.length - 1];
      const fontSize = Math.max(...current.map((p) => p.fontSize));
      lines.push({
        str: str.trim(),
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

  return lines.filter((line) => line.str.length > 0);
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

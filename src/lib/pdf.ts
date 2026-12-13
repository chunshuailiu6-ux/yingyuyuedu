import * as pdfjs from 'pdfjs-dist';
// 用 blob URL 注册 worker：打包后页面是 file://，直接指向 file:// 的 worker 会被拦，
// 内联成 blob 就与页面同源了。只有第一次打开 PDF 时才会创建。
import workerSource from 'pdfjs-dist/build/pdf.worker.min.js?raw';

export type PdfDoc = pdfjs.PDFDocumentProxy;
export type PdfPage = pdfjs.PDFPageProxy;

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
  const task = pdfjs.getDocument({
    data,
    isEvalSupported: false,
    // 考研真题里常用系统字体，别去下载 CMap
    useSystemFonts: true,
  });
  return task.promise;
}

export interface PageTextBox {
  str: string;
  left: number;
  top: number;
  width: number;
  height: number;
  fontSize: number;
}

/**
 * 把一页的文字定位信息换算成页面坐标，用来铺一层透明的可选文字
 * （照着 pdf.js 自己的 text layer 算法来）。
 */
export function measureTextLayer(page: PdfPage, viewport: pdfjs.PageViewport): Promise<PageTextBox[]> {
  return page.getTextContent().then((content) => {
    const boxes: PageTextBox[] = [];
    for (const raw of content.items) {
      const item = raw as { str?: string; transform?: number[]; width?: number; height?: number };
      if (!item.str || !item.transform) continue;
      const tx = pdfjs.Util.transform(viewport.transform, item.transform);
      const angle = Math.atan2(tx[1], tx[0]);
      const fontHeight = Math.hypot(tx[2], tx[3]);
      if (!fontHeight || !Number.isFinite(fontHeight)) continue;
      let left = tx[4];
      let top = tx[5] - fontHeight;
      if (angle !== 0) {
        left = tx[4] + fontHeight * Math.sin(angle);
        top = tx[5] - fontHeight * Math.cos(angle);
      }
      boxes.push({
        str: item.str,
        left,
        top,
        width: Math.max(1, (item.width || 0) * viewport.scale),
        height: Math.max(1, fontHeight),
        fontSize: fontHeight,
      });
    }
    return boxes;
  });
}

export function pageSize(page: PdfPage): { width: number; height: number } {
  const viewport = page.getViewport({ scale: 1 });
  return { width: viewport.width, height: viewport.height };
}

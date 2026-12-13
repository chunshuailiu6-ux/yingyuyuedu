'use strict';

/**
 * PDF import.
 *
 * A PDF is a pile of absolutely positioned glyphs, so "import" means
 * reconstructing the reading order: group glyphs into lines, split pages into
 * columns when there are two, drop running heads and page numbers, then reflow
 * the hard-wrapped lines back into paragraphs and undo hyphenation.
 */

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

let pdfjsLib = null;

/**
 * Some CJK fonts map characters to the Kangxi Radicals / CJK Radicals blocks
 * (e.g. ⼀ U+2F00 instead of 一 U+4E00). NFKC turns most of them into normal
 * ideographs; the ones without a decomposition are covered by the table below.
 */
const RADICAL_FALLBACK = {
  '⺁': '厂', '⺅': '亻', '⺉': '刂', '⺋': '㔾', '⺌': '小', '⺍': '小', '⺎': '兀', '⺏': '尢',
  '⺐': '尢', '⺑': '尣', '⺒': '巳', '⺓': '幺', '⺔': '彑', '⺖': '忄', '⺗': '心', '⺘': '扌',
  '⺙': '攵', '⺛': '旡', '⺜': '日', '⺝': '月', '⺞': '歺', '⺟': '母', '⺠': '民', '⺡': '氵',
  '⺢': '氺', '⺣': '灬', '⺤': '爫', '⺥': '爫', '⺦': '丬', '⺧': '牛', '⺨': '犭', '⺩': '王',
  '⺪': '疋', '⺫': '目', '⺬': '示', '⺭': '礻', '⺮': '竹', '⺯': '糸', '⺰': '纟', '⺱': '罒',
  '⺲': '罒', '⺳': '网', '⺴': '网', '⺵': '网', '⺶': '羊', '⺷': '羊', '⺸': '羊', '⺹': '耂',
  '⺺': '肀', '⺻': '聿', '⺼': '月', '⺽': '臼', '⺾': '艹', '⺿': '艹', '⻀': '艹', '⻁': '虎',
  '⻂': '衤', '⻃': '覀', '⻄': '西', '⻅': '见', '⻆': '角', '⻇': '角', '⻈': '讠', '⻉': '贝',
  '⻊': '足', '⻋': '车', '⻌': '辶', '⻍': '辶', '⻎': '辶', '⻏': '阝', '⻐': '钅', '⻑': '長',
  '⻒': '镸', '⻓': '长', '⻔': '门', '⻕': '阝', '⻖': '阝', '⻗': '雨', '⻘': '青', '⻙': '韦',
  '⻚': '页', '⻛': '风', '⻜': '飞', '⻝': '食', '⻞': '飠', '⻟': '食', '⻠': '马', '⻡': '马',
  '⻢': '马', '⻣': '骨', '⻤': '鬼', '⻥': '鱼', '⻦': '鸟', '⻧': '卤', '⻨': '麦', '⻩': '黄',
  '⻪': '黾', '⻫': '齐', '⻬': '齐', '⻭': '齿', '⻮': '歯', '⻯': '龙', '⻰': '龙', '⻱': '龟',
  '⻲': '亀', '⻳': '龟',
};

function normalizeCjk(text) {
  return text.replace(/[\u2e80-\u2eff\u2f00-\u2fdf]/g, (ch) => {
    const normalized = ch.normalize('NFKC');
    if (/[\u3400-\u9fff\uf900-\ufaff]/.test(normalized)) return normalized;
    return RADICAL_FALLBACK[ch] || ch;
  });
}

function getPdfjs() {
  if (pdfjsLib) return pdfjsLib;
  pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
  return pdfjsLib;
}

function pdfjsAssetDir(name) {
  // pdfjs-dist ships cmaps/ and standard_fonts/ next to build/.
  const pkg = require.resolve('pdfjs-dist/package.json');
  return path.join(path.dirname(pkg), name) + path.sep;
}

// ------------------------------------------------------------------ glyphs
function itemsToLines(items, pageHeight) {
  const glyphs = [];
  for (const item of items) {
    if (typeof item.str !== 'string' || !item.str.trim()) continue;
    const transform = item.transform || [];
    const size = Math.abs(item.height || transform[3] || 10) || 10;
    glyphs.push({
      text: item.str,
      x: transform[4] || 0,
      y: transform[5] || 0,
      w: item.width || 0,
      size,
    });
  }
  glyphs.sort((a, b) => (Math.abs(a.y - b.y) > 2 ? b.y - a.y : a.x - b.x));

  const lines = [];
  for (const glyph of glyphs) {
    const line = lines[lines.length - 1];
    const sameRow = line && Math.abs(line.y - glyph.y) <= Math.max(2, glyph.size * 0.45);
    // A big horizontal jump at the same height means a second column, not a
    // continuation of this line.
    const adjacent = sameRow && glyph.x - line.x1 < Math.max(24, glyph.size * 3.5);
    if (line && sameRow && adjacent) {
      line.glyphs.push(glyph);
      line.y = (line.y * (line.glyphs.length - 1) + glyph.y) / line.glyphs.length;
      line.x1 = Math.max(line.x1, glyph.x + glyph.w);
    } else {
      lines.push({ y: glyph.y, glyphs: [glyph], x1: glyph.x + glyph.w });
    }
  }

  const out = [];
  for (const line of lines) {
    line.glyphs.sort((a, b) => a.x - b.x);
    let text = '';
    let prevEnd = null;
    let size = 0;
    for (const glyph of line.glyphs) {
      if (prevEnd !== null) {
        const gap = glyph.x - prevEnd;
        const needsSpace = gap > Math.max(1.2, glyph.size * 0.16);
        const endsWithSpace = /\s$/.test(text);
        const startsWithSpace = /^\s/.test(glyph.text);
        if (needsSpace && !endsWithSpace && !startsWithSpace) text += ' ';
      }
      text += glyph.text;
      prevEnd = glyph.x + glyph.w;
      size = Math.max(size, glyph.size);
    }
    const cleaned = text.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    const first = line.glyphs[0];
    const last = line.glyphs[line.glyphs.length - 1];
    out.push({
      text: cleaned,
      x0: first.x,
      x1: last.x + last.w,
      y: line.y,
      size: size || 10,
    });
  }
  out.sort((a, b) => b.y - a.y || a.x0 - b.x0);
  return out;
}

// ------------------------------------------------------------------ columns
function splitColumns(lines, pageWidth) {
  if (lines.length < 6) return [lines];
  const starts = Array.from(new Set(lines.map((l) => Math.round(l.x0)))).sort((a, b) => a - b);
  let bestGap = 0;
  let cut = 0;
  for (let i = 1; i < starts.length; i += 1) {
    const gap = starts[i] - starts[i - 1];
    if (gap > bestGap) {
      bestGap = gap;
      cut = (starts[i] + starts[i - 1]) / 2;
    }
  }
  if (!cut || bestGap < pageWidth * 0.16) return [lines];

  const left = lines.filter((l) => l.x0 < cut);
  const right = lines.filter((l) => l.x0 >= cut);
  if (left.length < 3 || right.length < 3) return [lines];

  const leftEdge = Math.max(...left.map((l) => l.x1));
  const rightEdge = Math.min(...right.map((l) => l.x0));
  // The two blocks must not overlap horizontally, otherwise it is just ragged
  // left/right alignment within one column.
  if (rightEdge - leftEdge < 8) return [lines];
  return [left, right];
}

// ------------------------------------------------------------------ reflow
const BULLET = /^([•·▪◦‣*]|[-–—]\s|\d{1,2}[.)]\s|\(?[a-zA-Z][.)]\s)/;
const SENTENCE_END = /[.!?。！？]["'”’)\]]?$/;
const LABEL_END = /[:：]$/;
const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;

// Chinese lines are wrapped without spaces, so gluing them with one would
// leave "身份证号 复现" where the page reads "身份证号复现".
function joinLines(previous, next) {
  const last = previous.slice(-1);
  const first = next.charAt(0);
  if (CJK.test(last) && CJK.test(first)) return previous + next;
  return `${previous} ${next}`;
}

function reflowColumn(lines, { typicalWidth }) {
  const paragraphs = [];
  let current = null;
  let prev = null;

  for (const line of lines) {
    const isFirstOfBlock = !current || !prev;
    let startNew = isFirstOfBlock;

    if (!isFirstOfBlock) {
      const gap = prev.y - line.y;
      const lineStep = Math.max(prev.size, line.size) * 1.2;
      if (gap > lineStep * 1.75) startNew = true;
      else if (Math.abs(line.size - prev.size) > 1.5) startNew = true;
      else if (line.x0 - prev.x0 > Math.max(6, line.size * 0.5)) startNew = true;
      else if (BULLET.test(line.text)) startNew = true;
      else if (SENTENCE_END.test(prev.text) && prev.x1 - prev.x0 < typicalWidth * 0.8) startNew = true;
      else if (LABEL_END.test(prev.text) && prev.x1 - prev.x0 < typicalWidth * 0.7) startNew = true;
    }

    if (startNew) {
      current = { lines: [line.text] };
      paragraphs.push(current);
    } else if (/-$/.test(current.lines[current.lines.length - 1]) && /^[a-z]/.test(line.text)) {
      const last = current.lines.length - 1;
      current.lines[last] = current.lines[last].slice(0, -1) + line.text;
    } else {
      const last = current.lines.length - 1;
      current.lines[last] = joinLines(current.lines[last], line.text);
    }
    prev = line;
  }

  return paragraphs
    .map((p) => p.lines.join(' ').replace(/\s+/g, ' ').trim())
    .filter((text) => text.length > 1);
}

// ------------------------------------------------------------------ heads
function stripRunningHeads(pages, keepLine) {
  const counts = new Map();
  const keyOf = (text) => text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  const multiPage = pages.length > 1;

  for (const page of pages) {
    for (const line of page.lines) {
      if (line.y > 70 && line.y < page.height - 70) continue;
      const key = keyOf(line.text);
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }
  }

  const threshold = Math.max(2, Math.ceil(pages.length * 0.5));
  for (const page of pages) {
    page.lines = page.lines.filter((line) => {
      if (line === keepLine) return true;

      const fromTop = page.height - line.y;
      const fromBottom = line.y;
      const nearEdge = fromTop < 70 || fromBottom < 70;
      if (!nearEdge) return true;

      if (/^[-–—\s]*\d{1,4}[-–—\s]*$/.test(line.text)) return false;
      if (/^page\s+\d+(\s+(of|\/)\s+\d+)?$/i.test(line.text)) return false;
      if (multiPage && (counts.get(keyOf(line.text)) || 0) >= threshold) return false;

      // A single-page document has no repetition to compare against, so drop
      // only short unpunctuated lines hugging the paper edge.
      if (!multiPage && (fromTop < 64 || fromBottom < 48)) {
        const looksLikeBody =
          line.text.length > 80 || /[.!?。！？]["'”’)\]]?$/.test(line.text) || /\s{2,}/.test(line.text);
        if (!looksLikeBody) return false;
      }
      return true;
    });
  }
}

// ------------------------------------------------------------------ title
function pickTitle(metaTitle, firstLine, fileName) {
  const meta = String(metaTitle || '').replace(/\s+/g, ' ').trim();
  if (meta.length >= 3 && meta.length <= 140 && !/^(untitled|microsoft word|document\d*)$/i.test(meta)) {
    return meta;
  }
  const line = String(firstLine || '').replace(/\s+/g, ' ').trim();
  if (line.length >= 3 && line.length <= 120 && !SENTENCE_END.test(line)) return line;
  const base = String(fileName || '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!base) return '未命名文章';
  return base
    .split(/\s+/)
    .map((word) => (word.length > 2 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');
}

// ------------------------------------------------------------------ entry
async function extractPdf(filePath, options = {}) {
  const fileName = options.fileName || path.basename(filePath || '');
  const data = new Uint8Array(fs.readFileSync(filePath));

  const pdfjs = getPdfjs();
  let doc;
  try {
    doc = await pdfjs.getDocument({
      data,
      isEvalSupported: false,
      useSystemFonts: false,
      disableFontFace: true,
      standardFontDataUrl: pdfjsAssetDir('standard_fonts'),
      cMapUrl: pathToFileURL(pdfjsAssetDir('cmaps')).href,
      cMapPacked: true,
      verbosity: 0,
    }).promise;
  } catch (err) {
    if (err && (err.name === 'PasswordException' || /password/i.test(err.message || ''))) {
      throw new Error('这份 PDF 有密码保护，无法读取');
    }
    throw new Error(`PDF 解析失败：${(err && err.message) || '文件可能已损坏'}`);
  }

  const pageCount = doc.numPages;
  const metaTitle = await (async () => {
    try {
      const meta = await doc.getMetadata();
      return (meta && meta.info && meta.info.Title) || '';
    } catch {
      return '';
    }
  })();
  const pages = [];
  let rawChars = 0;

  for (let index = 1; index <= pageCount; index += 1) {
    const page = await doc.getPage(index);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const lines = itemsToLines(content.items, viewport.height);
    rawChars += lines.reduce((sum, line) => sum + line.text.length, 0);
    pages.push({ lines, height: viewport.height, width: viewport.width, index });
    page.cleanup();
  }

  await doc.destroy();

  if (rawChars < 40) {
    // 扫描件：阅读页本来就按原样显示，文本只是附带信息，允许为空
    if (options.allowEmpty) {
      return { paragraphs: [], pages: pageCount, title: (metaTitle || fileName || '').trim() };
    }
    throw new Error(
      '这份 PDF 里没有可提取的文字（可能是扫描件或图片）。可以用 OCR 工具转成文本后再导入。'
    );
  }

  const firstPage = pages[0];
  const titleLine = firstPage
    ? firstPage.lines.find((line) => firstPage.height - line.y >= 56) || firstPage.lines[0] || null
    : null;

  stripRunningHeads(pages, titleLine);

  const firstLine = titleLine ? titleLine.text : '';

  const paragraphs = [];
  for (const page of pages) {
    if (!page.lines.length) continue;
    const columns = splitColumns(page.lines, page.width);
    for (const column of columns) {
      const typicalWidth = Math.max(...column.map((l) => l.x1 - l.x0), 1);
      paragraphs.push(...reflowColumn(column, { typicalWidth }));
    }
  }

  const cleaned = [];
  for (const paragraph of paragraphs) {
    // Drop hyphenation leftovers and stray single characters produced by
    // ligature splitting.
    const text = normalizeCjk(
      paragraph
        .replace(/\s+([,.;:!?])/g, '$1')
        .replace(/-\s+([a-z])/g, '-$1')
        .replace(/\s{2,}/g, ' ')
        .trim()
    );
    if (text.length < 2) continue;
    if (cleaned.length && cleaned[cleaned.length - 1] === text) continue;
    cleaned.push(text);
  }

  if (!cleaned.length) {
    if (options.allowEmpty) {
      return { paragraphs: [], pages: pageCount, title: (metaTitle || fileName || '').trim() };
    }
    throw new Error('没能从这份 PDF 里还原出可读的段落');
  }

  // 期刊类 PDF 的页眉页脚会混进正文：「经济学人-科技 2026-09-21 4 分钟音频 原文」
  // 「来源：每日英语听力 · 经济学人」。这些整段没有英文、形态又很固定，直接丢掉，
  // 免得正文第一句变成一行中文刊头。
  const isMetadata = (text) => {
    if (/[A-Za-z]/.test(text)) return false;
    return (
      /分钟音频/.test(text) ||
      /^来源[:：]/.test(text) ||
      /^原文$/.test(text) ||
      /^\d{4}[-/年]\d{1,2}([-/月]\d{1,2})?日?$/.test(text)
    );
  };
  const body = cleaned.filter((text) => !isMetadata(text));
  if (body.length >= 3) {
    cleaned.length = 0;
    cleaned.push(...body);
  }

  const trimmedTitle = pickTitle(metaTitle, firstLine, fileName);

  // If the first paragraph is just the title repeated, drop it from the body.
  if (cleaned.length > 1 && cleaned[0].replace(/\s+/g, ' ').trim().toLowerCase() === trimmedTitle.toLowerCase()) {
    cleaned.shift();
  }

  return {
    title: trimmedTitle,
    paragraphs: cleaned,
    pages: pageCount,
  };
}

module.exports = { extractPdf };

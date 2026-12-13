import type { OcrWord } from '../types';

/** OCR 出来的一行字：同一行的词按 x 排好，拼成一行文本 */
export interface OcrLine {
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface OcrDocument {
  /** 正文段落（英文或中文正文） */
  paragraphs: string[];
  /** 与 paragraphs 对齐的中文译文：双语扫描件里每段下面那行中文会落到这里 */
  translations: string[];
}

const CJK = /[\u2E80-\u9FFF\u3000-\u303F\uF900-\uFAFF\uFF00-\uFFEF]/;
const PAGE_NUMBER = /^[\s\-–—·•|.,]*\d{1,4}[\s\-–—·•|.,]*$/;

/** 中文与标点之间粘着的空格去掉：「英语 (一 ) 试题」→「英语(一)试题」 */
const CJK_CLASS = '\\u2E80-\\u9FFF\\u3000-\\u303F\\uF900-\\uFAFF\\uFF00-\\uFFEF';
const PUNCT_CLASS = '()\\[\\]{},.;:!?“”"\'‘’、，。；：！？《》〈〉（）';
const CJK_SPACE_BEFORE_PUNCT = new RegExp(`(?<=[${CJK_CLASS}]) +(?=[${PUNCT_CLASS}])`, 'g');
const CJK_SPACE_AFTER_PUNCT = new RegExp(`(?<=[${PUNCT_CLASS}]) +(?=[${CJK_CLASS}])`, 'g');

function tidy(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(CJK_SPACE_BEFORE_PUNCT, '')
    .replace(CJK_SPACE_AFTER_PUNCT, '')
    .trim();
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** 这一行是不是「中文那一行」：汉字占大头就算 */
function isChineseLine(text: string): boolean {
  const chars = [...text];
  if (!chars.length) return false;
  const cjk = chars.filter((ch) => CJK.test(ch)).length;
  return cjk / chars.length > 0.55;
}

/** 拼接两段文字：中文与中文之间不补空格，其余按空格分开 */
function joinText(left: string, right: string): string {
  if (!left) return right;
  if (!right) return left;
  const a = left.slice(-1);
  const b = right.slice(0, 1);
  if (CJK.test(a) && CJK.test(b)) return left + right;
  return `${left} ${right}`;
}

/** 把一页的词框归成一行行（同一行里高低不齐的词框，差半行以内都算一行） */
export function wordsToLines(words: OcrWord[]): OcrLine[] {
  const boxes = words
    .map((word) => ({
      text: (word.text || '').trim(),
      left: word.x0,
      right: word.x1,
      top: word.y0,
      bottom: word.y1,
    }))
    .filter((box) => box.text && box.right - box.left > 0.5 && box.bottom - box.top > 0.5);
  if (!boxes.length) return [];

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

  const lines: OcrLine[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.left - b.left);
    let text = '';
    for (const box of row) {
      const tight = CJK.test(text.slice(-1)) && CJK.test(box.text.slice(0, 1));
      if (text && !tight && !text.endsWith('-')) text += ' ';
      text += box.text;
    }
    const line: OcrLine = {
      text,
      left: row[0].left,
      right: Math.max(...row.map((box) => box.right)),
      top: Math.min(...row.map((box) => box.top)),
      bottom: Math.max(...row.map((box) => box.bottom)),
    };
    // 页码、装饰线那种孤零零的数字不算正文
    if (PAGE_NUMBER.test(line.text) && line.right - line.left < (line.bottom - line.top) * 4) continue;
    lines.push(line);
  }
  return lines;
}

/**
 * 把一页页的行拼成一段段正文：
 * 行间距忽然变大、首行缩进、上一行没排满就收尾——这三种情况断开段落；
 * 跨页的句子（上一页最后一行没结束、下一页接着小写开头）接回去。
 * 双语扫描件里「一段英文 + 紧跟的几行中文」会拆成正文和译文两栏，
 * 阅读页就还是一句英文一句中文的样子。
 */
export function linesToDocument(pages: OcrLine[][]): OcrDocument {
  const paragraphs: string[] = [];
  const translations: string[] = [];
  let en = '';
  let zh = '';
  let prev: OcrLine | null = null;

  const pushParagraph = (text: string) => {
    const clean = tidy(text);
    if (!clean) return;
    paragraphs.push(clean);
    translations.push('');
  };

  const pushTranslation = (text: string) => {
    const clean = tidy(text);
    if (!clean) return;
    const last = paragraphs.length - 1;
    if (last < 0) {
      // 整篇都是中文：中文本身就是正文
      paragraphs.push(clean);
      translations.push('');
      return;
    }
    if (!paragraphs[last]) {
      // 这一段只有中文，没有对应的英文
      paragraphs[last] = clean;
      return;
    }
    if (isChineseLine(paragraphs[last])) {
      // 上一段本身就是中文正文（整篇中文的扫描件），接着往下写
      paragraphs[last] = joinText(paragraphs[last], clean);
      return;
    }
    translations[last] = joinText(translations[last] || '', clean);
  };

  const flushEn = () => {
    if (en) pushParagraph(en);
    en = '';
  };
  const flushZh = () => {
    if (zh) pushTranslation(zh);
    zh = '';
  };

  for (const page of pages) {
    const rows = [...page].sort((a, b) => a.top - b.top);
    if (!rows.length) {
      flushEn();
      flushZh();
      prev = null;
      continue;
    }
    const baseLeft = median(rows.map((row) => row.left));
    const width = Math.max(...rows.map((row) => row.right)) - baseLeft;
    const lineHeight = median(rows.map((row) => row.bottom - row.top));

    for (const line of rows) {
      if (isChineseLine(line.text)) {
        // 中文行：前面那段英文先收尾，这行中文挂到它下面当译文
        flushEn();
        zh = joinText(zh, line.text);
        prev = line;
        continue;
      }
      flushZh();
      if (prev && lineHeight > 0) {
        const gap = line.top - prev.bottom;
        const indent = line.left - baseLeft;
        const prevShort = prev.right < baseLeft + width * 0.62;
        const prevEnds = /[.!?。！？；：”"'）)]$/.test(prev.text);
        if (gap > lineHeight * 0.85 || indent > lineHeight * 0.9 || (prevShort && prevEnds)) flushEn();
      }
      if (en.endsWith('-') && /[a-z]/.test(line.text.slice(0, 1))) en = `${en.slice(0, -1)}${line.text}`;
      else en = joinText(en, line.text);
      prev = line;
    }
  }
  flushEn();
  flushZh();

  // 去掉开头那类空的正文（只用来挂译文的位置）
  const docs: OcrDocument = { paragraphs: [], translations: [] };
  for (let i = 0; i < paragraphs.length; i += 1) {
    if (!paragraphs[i] && !translations[i]) continue;
    docs.paragraphs.push(paragraphs[i]);
    docs.translations.push(translations[i]);
  }
  return docs;
}

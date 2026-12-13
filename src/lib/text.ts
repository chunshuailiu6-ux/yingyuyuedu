export function normalizeText(input: string): string {
  return String(input || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\t/g, '  ')
    .replace(/[\u2e80-\u2eff\u2f00-\u2fdf]/g, (ch) => {
      const normalized = ch.normalize('NFKC');
      return /[\u3400-\u9fff\uf900-\ufaff]/.test(normalized) ? normalized : ch;
    })
    .trim();
}

export function splitParagraphs(input: string): string[] {
  const text = normalizeText(input);
  if (!text) return [];
  return text
    .split(/\n{2,}/)
    .map((block) =>
      block
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join(' ')
        .replace(/[ ]{2,}/g, ' ')
        .trim()
    )
    .filter(Boolean);
}

export function markdownToText(md: string): string {
  let text = normalizeText(md);
  text = text.replace(/```[\s\S]*?```/g, (block) =>
    block.replace(/```[a-z]*\n?/g, '').replace(/```/g, '')
  );
  text = text
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^[ \t]*[-*+][ \t]+/gm, '\n\n· ')
    .replace(/^[ \t]*\d+[.)][ \t]+/gm, '\n\n')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s*([-*_]\s*){3,}$/gm, '')
    .replace(/<[^>]+>/g, '');
  return text;
}

export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript,svg,iframe').forEach((el) => el.remove());
  const blocks = Array.from(
    doc.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,figcaption,td')
  )
    .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (blocks.length >= 2) return blocks.join('\n\n');
  return (doc.body.textContent || '').replace(/[ \t]+/g, ' ').trim();
}

export function titleFromFileName(name: string): string {
  const base = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!base) return '未命名文章';
  return base
    .split(/\s+/)
    .map((w) => (w.length > 2 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ');
}

import { pairBilingual } from './sentences';

export function fileToParagraphs(
  file: {
    text?: string;
    ext?: string;
    name?: string;
    paragraphs?: string[];
    title?: string;
  },
  /** PDF 原文模式下不做双语配对，文本保持提取时的原样（只用于字数与查词上下文） */
  opts: { raw?: boolean } = {}
): {
  title: string;
  paragraphs: string[];
  translations: string[];
} {
  const ext = (file.ext || (file.name || '').match(/\.[^.]+$/)?.[0] || '').toLowerCase();
  const raw = file.text || '';
  let text = raw;
  let title = titleFromFileName(file.name || '未命名文章');

  // PDFs arrive already reflowed from the main process.
  if (Array.isArray(file.paragraphs) && file.paragraphs.length) {
    if (opts.raw) {
      return {
        title: (file.title || '').trim() || title,
        paragraphs: file.paragraphs.map((p) => String(p).trim()).filter(Boolean),
        translations: [],
      };
    }
    const paired = pairBilingual(file.paragraphs);
    return {
      title: (file.title || '').trim() || title,
      paragraphs: paired.paragraphs,
      translations: paired.translations,
    };
  }

  if (ext === '.html' || ext === '.htm') {
    const head = raw.match(/<title[^>]*>([^<]{2,140})<\/title>/i);
    const h1 = raw.match(/<h1[^>]*>([\s\S]{2,160}?)<\/h1>/i);
    const found = (head && head[1]) || (h1 && h1[1]) || '';
    const clean = found.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (clean) title = clean;
    text = htmlToText(raw);
  } else if (ext === '.md' || ext === '.markdown') {
    const heading = raw.match(/^[ \t]*#[ \t]+(.{2,140})$/m);
    if (heading) title = heading[1].replace(/\s+/g, ' ').trim();
    text = markdownToText(raw);
  } else {
    const firstLine = raw.split(/\r?\n/).find((line) => line.trim()) || '';
    const blocks = raw.trim().split(/\n\s*\n/).filter((b) => b.trim());
    const candidate = firstLine.replace(/\s+/g, ' ').trim();
    if (
      blocks.length > 1 &&
      candidate.length >= 2 &&
      candidate.length <= 90 &&
      !/[.!?;。！？；]$/.test(candidate)
    ) {
      title = candidate;
    }
  }

  const paragraphs = splitParagraphs(text);
  // A titled document usually opens with its own title line; the heading is
  // already shown above the article, so drop the duplicate.
  if (paragraphs.length > 1 && paragraphs[0].replace(/\s+/g, ' ').trim() === title) {
    paragraphs.shift();
  }
  const paired = pairBilingual(paragraphs);
  return { title, paragraphs: paired.paragraphs, translations: paired.translations };
}

export function readingMinutes(words: number): number {
  return Math.max(1, Math.round(words / 230));
}

export function formatDate(ts: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const sameYear = d.getFullYear() === now.getFullYear();
  const md = `${d.getMonth() + 1}月${d.getDate()}日`;
  return sameYear ? md : `${d.getFullYear()}年${md}`;
}

export function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  const min = Math.round(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.round(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  const day = Math.round(hour / 24);
  if (day < 30) return `${day} 天前`;
  return formatDate(ts);
}

const WORD_CHAR = /[A-Za-z'’\-]/;

export function wordAtOffset(text: string, offset: number): { start: number; end: number; word: string } | null {
  if (!text) return null;
  let idx = Math.min(Math.max(offset, 0), text.length - 1);
  if (!WORD_CHAR.test(text[idx] || '')) {
    if (idx > 0 && WORD_CHAR.test(text[idx - 1])) idx -= 1;
    else if (WORD_CHAR.test(text[idx + 1] || '')) idx += 1;
    else return null;
  }
  let start = idx;
  let end = idx + 1;
  while (start > 0 && WORD_CHAR.test(text[start - 1])) start -= 1;
  while (end < text.length && WORD_CHAR.test(text[end])) end += 1;
  const raw = text.slice(start, end);
  const trimmed = raw.replace(/^[-'’]+/, '').replace(/[-'’]+$/, '');
  if (trimmed.length < 2) return null;
  const shift = raw.indexOf(trimmed);
  return { start: start + shift, end: start + shift + trimmed.length, word: trimmed };
}

export function classNames(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function sentenceAround(text: string, start: number, end: number, limit = 220): string {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const startIdx = Math.max(before.lastIndexOf('. '), before.lastIndexOf('? '), before.lastIndexOf('! '), before.lastIndexOf('\n'));
  let endIdx = after.search(/[.?!]\s/);
  const head = startIdx >= 0 ? before.slice(startIdx + 1) : before;
  const tail = endIdx >= 0 ? after.slice(0, endIdx + 1) : after;
  const sentence = `${head}${text.slice(start, end)}${tail}`.replace(/\s+/g, ' ').trim();
  return sentence.length > limit ? `${sentence.slice(0, limit)}…` : sentence;
}

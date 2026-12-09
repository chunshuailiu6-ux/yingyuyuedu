export interface Sentence {
  start: number;
  end: number;
  text: string;
}

const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'eg', 'ie', 'fig', 'figs',
  'no', 'nos', 'vol', 'vols', 'pp', 'al', 'ca', 'cf', 'ed', 'eds', 'jan', 'feb', 'mar', 'apr',
  'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'inc', 'ltd', 'co', 'corp', 'dept',
  'univ', 'approx', 'est', 'p', 'ch', 'sec', 'exp',
]);

const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;
const CLOSERS = /["'”’)\]」』）】]/;
const OPENER = /["'“‘(\[]/;

function isCjkChar(ch: string): boolean {
  return CJK.test(ch);
}

/** Share of CJK characters, used to tell a translation apart from body text. */
export function cjkRatio(text: string): number {
  const visible = text.replace(/\s/g, '');
  if (!visible) return 0;
  let cjk = 0;
  for (const ch of visible) if (isCjkChar(ch)) cjk += 1;
  return cjk / visible.length;
}

function lastWord(chunk: string): string {
  const match = chunk.match(/([A-Za-z.]+)\s*$/);
  return match ? match[1] : '';
}

function pushRange(out: Sentence[], text: string, from: number, to: number): number {
  let a = from;
  let b = to;
  while (a < b && /\s/.test(text[a])) a += 1;
  while (b > a && /\s/.test(text[b - 1])) b -= 1;
  if (b > a) out.push({ start: a, end: b, text: text.slice(a, b) });
  return b;
}

/**
 * Split a paragraph into sentences, keeping character offsets so highlights can
 * still be stored against the paragraph text.
 */
export function splitSentences(input: string): Sentence[] {
  const text = input || '';
  const out: Sentence[] = [];
  let start = 0;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (ch === '.' || ch === '!' || ch === '?' || ch === '…') {
      let j = i;
      while (j + 1 < text.length && /[.!?…]/.test(text[j + 1])) j += 1;
      let k = j + 1;
      while (k < text.length && CLOSERS.test(text[k])) k += 1;

      const prevChar = text[i - 1] || '';
      const next = text[k];
      const afterSpaces = text.slice(k).trimStart();
      const nextChar = afterSpaces[0] || '';
      const word = lastWord(text.slice(start, i + 1)).replace(/\./g, '').toLowerCase();

      let cut = false;
      if (!next) {
        cut = true;
      } else if (/\s/.test(next)) {
        if (/\d/.test(prevChar) && /\d/.test(nextChar)) cut = false; // 3. 14 / 3.14
        else if (word.length === 1 && /[a-z]/i.test(word)) cut = false; // initials: J. K.
        else if (ABBREVIATIONS.has(word)) cut = false;
        else if (OPENER.test(nextChar)) cut = true;
        else if (isCjkChar(nextChar) || /[A-Z0-9“"']/.test(nextChar)) cut = true;
      } else if (next === ' ' || next === '\n') {
        cut = true;
      }

      if (cut) {
        start = pushRange(out, text, start, k);
        i = start;
        continue;
      }
      i = j + 1;
      continue;
    }

    if (/[。！？；]/.test(ch)) {
      let k = i + 1;
      while (k < text.length && CLOSERS.test(text[k])) k += 1;
      start = pushRange(out, text, start, k);
      i = start;
      continue;
    }

    i += 1;
  }

  if (start < text.length) pushRange(out, text, start, text.length);
  return out;
}

export interface BilingualSplit {
  paragraphs: string[];
  translations: string[];
}

/**
 * Many imported PDFs (and pasted articles) already carry the Chinese version
 * right after each English paragraph. Pull those out into a parallel array so
 * the reader can show "English sentence / 译文" without mixing the two.
 */
export function pairBilingual(paragraphs: string[]): BilingualSplit {
  const clean = paragraphs.map((p) => String(p).replace(/\s+/g, ' ').trim()).filter(Boolean);
  const empty = clean.map(() => '');
  if (clean.length < 2) return { paragraphs: clean, translations: empty };

  const ratios = clean.map(cjkRatio);
  const chineseBlocks = ratios.filter((r) => r >= 0.3).length;
  // A mostly Chinese document is not a bilingual pair; leave it alone.
  if (chineseBlocks / clean.length > 0.5) return { paragraphs: clean, translations: empty };
  if (chineseBlocks === 0) return { paragraphs: clean, translations: empty };

  const out: string[] = [];
  const trans: string[] = [];
  const outRatio: number[] = [];

  for (let i = 0; i < clean.length; i += 1) {
    const isTranslation = ratios[i] >= 0.3;
    const prevIsEnglish = outRatio.length > 0 && outRatio[outRatio.length - 1] < 0.3;
    if (isTranslation && prevIsEnglish) {
      trans[trans.length - 1] = trans[trans.length - 1]
        ? `${trans[trans.length - 1]} ${clean[i]}`
        : clean[i];
      continue;
    }
    out.push(clean[i]);
    trans.push('');
    outRatio.push(ratios[i]);
  }

  return { paragraphs: out, translations: trans };
}

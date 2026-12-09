import type { Highlight } from '../types';

export interface Segment {
  text: string;
  hl?: Highlight;
  isLastOfHl?: boolean;
}

/** Split a paragraph into text segments so highlights can be rendered as <mark>. */
export function buildSegments(text: string, highlights: Highlight[]): Segment[] {
  if (!highlights.length || !text) return [{ text }];

  const cuts = new Set<number>([0, text.length]);
  const valid = highlights.filter((h) => h.end > h.start && h.start < text.length);
  if (!valid.length) return [{ text }];
  for (const h of valid) {
    cuts.add(Math.max(0, Math.min(text.length, h.start)));
    cuts.add(Math.max(0, Math.min(text.length, h.end)));
  }
  const points = Array.from(cuts).sort((a, b) => a - b);
  const segments: Segment[] = [];

  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (b <= a) continue;
    let cover: Highlight | undefined;
    for (const h of valid) {
      if (h.start <= a && h.end >= b) {
        if (!cover || h.createdAt >= cover.createdAt) cover = h;
      }
    }
    segments.push({ text: text.slice(a, b), hl: cover });
  }

  const lastIndex = new Map<string, number>();
  segments.forEach((seg, index) => {
    if (seg.hl) lastIndex.set(seg.hl.id, index);
  });
  for (const [id, index] of lastIndex) {
    const hl = segments[index].hl;
    if (hl && hl.note && hl.note.trim()) segments[index].isLastOfHl = true;
    void id;
  }
  return segments;
}

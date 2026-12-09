export interface SelRange {
  pi: number;
  start: number;
  end: number;
  text: string;
}

function offsetIn(paragraph: HTMLElement, node: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(paragraph);
  try {
    range.setEnd(node, offset);
  } catch {
    return 0;
  }
  return range.toString().length;
}

export function offsetOfPoint(paragraph: HTMLElement, node: Node, offset: number): number {
  return offsetIn(paragraph, node, offset);
}

/**
 * Paragraphs are rendered as one element per sentence, so every element knows
 * the character offset its text starts at inside the paragraph.
 */
export function selectionToRanges(root: HTMLElement, range: Range): SelRange[] {
  const found: SelRange[] = [];
  const pieces = Array.from(root.querySelectorAll<HTMLElement>('p[data-pi]'));

  for (const piece of pieces) {
    if (!range.intersectsNode(piece)) continue;
    const text = piece.textContent || '';
    const base = Number(piece.dataset.start || 0);
    const hasStart = piece.contains(range.startContainer);
    const hasEnd = piece.contains(range.endContainer);
    const start = hasStart ? offsetIn(piece, range.startContainer, range.startOffset) : 0;
    const end = hasEnd ? offsetIn(piece, range.endContainer, range.endOffset) : text.length;
    if (end <= start) continue;
    found.push({
      pi: Number(piece.dataset.pi),
      start: base + start,
      end: base + end,
      text: text.slice(start, end),
    });
  }

  // A selection can cover several sentences of the same paragraph; fold them
  // back into a single range so one highlight is created per paragraph.
  const merged: SelRange[] = [];
  for (const piece of found.sort((a, b) => a.pi - b.pi || a.start - b.start)) {
    const last = merged[merged.length - 1];
    if (last && last.pi === piece.pi && piece.start - last.end <= 2) {
      last.end = Math.max(last.end, piece.end);
      last.text = `${last.text} ${piece.text}`.replace(/\s+/g, ' ').trim();
    } else {
      merged.push({ ...piece });
    }
  }
  return merged;
}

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

export function selectionToRanges(root: HTMLElement, range: Range): SelRange[] {
  const out: SelRange[] = [];
  const paragraphs = Array.from(root.querySelectorAll<HTMLElement>('p[data-pi]'));
  for (const p of paragraphs) {
    if (!range.intersectsNode(p)) continue;
    const text = p.textContent || '';
    const hasStart = p.contains(range.startContainer);
    const hasEnd = p.contains(range.endContainer);
    const start = hasStart ? offsetIn(p, range.startContainer, range.startOffset) : 0;
    const end = hasEnd ? offsetIn(p, range.endContainer, range.endOffset) : text.length;
    if (end > start) {
      out.push({ pi: Number(p.dataset.pi), start, end, text: text.slice(start, end) });
    }
  }
  return out;
}

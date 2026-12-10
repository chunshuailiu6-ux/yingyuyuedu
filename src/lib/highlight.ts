import type { Highlight } from '../types';

export interface HlNode {
  hl: Highlight;
  children: Array<HlNode | string>;
  /** 这个高亮在这段文字的最后一个片段，用来挂「有笔记」的小圆点 */
  showNote: boolean;
}

/**
 * 把一段文字按高亮切成可嵌套的树：范围大的在外面，范围小的（更短的）在里面。
 * 这样「句子高亮」里再高亮一个单词，两层颜色都在，不会互相盖掉。
 */
export function buildHighlightTree(text: string, highlights: Highlight[]): Array<HlNode | string> {
  if (!highlights.length || !text) return [text];

  const valid = highlights.filter((h) => h.end > h.start && h.start < text.length);
  if (!valid.length) return [text];

  const cuts = new Set<number>([0, text.length]);
  for (const h of valid) {
    cuts.add(Math.max(0, Math.min(text.length, h.start)));
    cuts.add(Math.max(0, Math.min(text.length, h.end)));
  }
  const points = Array.from(cuts).sort((a, b) => a - b);

  const root: Array<HlNode | string> = [];
  const path: HlNode[] = [];
  const append = (node: HlNode | string) => {
    const parent = path[path.length - 1];
    if (parent) parent.children.push(node);
    else root.push(node);
  };

  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (b <= a) continue;

    // 覆盖这一段的所有高亮，长的在外、短的在内；一样长时先建的在外层
    const stack = valid
      .filter((h) => h.start <= a && h.end >= b)
      .sort((x, y) => y.end - y.start - (x.end - x.start) || x.createdAt - y.createdAt || x.id.localeCompare(y.id));

    let keep = 0;
    while (keep < path.length && keep < stack.length && path[keep].hl.id === stack[keep].id) keep += 1;
    path.length = keep;
    for (let j = keep; j < stack.length; j += 1) {
      const node: HlNode = { hl: stack[j], children: [], showNote: false };
      append(node);
      path.push(node);
    }

    append(text.slice(a, b));

    for (const node of path) {
      // 只有写了笔记的高亮才挂小圆点
      if (node.hl.end === b && node.hl.note && node.hl.note.trim()) node.showNote = true;
    }
  }

  return root;
}

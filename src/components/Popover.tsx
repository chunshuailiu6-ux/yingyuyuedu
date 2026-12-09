import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface Anchor {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function anchorFromRect(rect: DOMRect): Anchor {
  return { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
}

interface PopoverProps {
  anchor: Anchor;
  children: ReactNode;
  className?: string;
  offset?: number;
  align?: 'center' | 'start';
}

export function Popover({ anchor, children, className = '', offset = 10, align = 'center' }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: anchor.x, top: anchor.y, ready: false });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = align === 'center' ? anchor.x + anchor.w / 2 - rect.width / 2 : anchor.x;
    left = Math.min(Math.max(12, left), vw - rect.width - 12);
    let top = anchor.y + anchor.h + offset;
    if (top + rect.height > vh - 12) top = anchor.y - rect.height - offset;
    top = Math.min(Math.max(12, top), vh - rect.height - 12);
    setPos({ left, top, ready: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor.x, anchor.y, anchor.w, anchor.h, offset, align, children]);

  useEffect(() => {
    const onResize = () => setPos((p) => ({ ...p, ready: false }));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return createPortal(
    <div
      ref={ref}
      className={`pop ${className}`}
      style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
    >
      {children}
    </div>,
    document.body
  );
}

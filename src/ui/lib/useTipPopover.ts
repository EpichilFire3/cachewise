import { useEffect, useRef, useState } from 'react';

/** Puts an open popover's box under its anchor, flush with its start or its end, above it when there is no room below, and always inside the window. */
export function placeUnder(box: HTMLElement, anchor: DOMRect, align: 'start' | 'end' = 'start') {
  // No positioning library (spec constraint).
  const { width, height } = box.getBoundingClientRect();
  const { innerWidth, innerHeight } = globalThis;
  const left = align === 'end' ? anchor.right - width : anchor.left;
  const fitsBelow = anchor.bottom + height <= innerHeight;
  box.style.setProperty('--tip-x', `${Math.max(8, Math.min(left, innerWidth - width - 8))}px`);
  box.style.setProperty('--tip-y', `${fitsBelow ? anchor.bottom : Math.max(8, anchor.top - height)}px`);
}

/** What TipOn and ChartTips share of the browser's popover feature: the popover's box placed under an anchor, and the pin that holds it open until Escape or a click elsewhere. `holds` says whether a click lands on the thing the popover belongs to, which is the wrapper unless the caller knows better. */
export function useTipPopover<Wrap extends HTMLElement>(holds: (wrap: Wrap, node: Node) => boolean = (wrap, node) => wrap.contains(node)) {
  const wrap = useRef<Wrap>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const [isPinned, setPinned] = useState(false);

  function show(anchor: DOMRect) {
    const el = pop.current;
    if (!el) return;
    el.togglePopover(true);
    placeUnder(el, anchor);
  }
  const hide = () => pop.current?.togglePopover(false);

  useEffect(() => {
    if (!isPinned) return;
    const unpin = () => {
      setPinned(false);
      hide();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && unpin();
    const onPointer = (e: PointerEvent) => wrap.current && !holds(wrap.current, e.target as Node) && unpin();
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [isPinned]);

  return { wrap, pop, isPinned, setPinned, show, hide };
}

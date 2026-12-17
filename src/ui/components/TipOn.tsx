import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react';

interface TriggerProps {
  id: string;
  onClick: (e: MouseEvent<HTMLElement>) => void;
}

/** Opens on hover and on focus of its trigger; a click pins it open until Escape or a click elsewhere. The trigger is drawn by the caller, which gives it the id for aria-describedby and the click that pins; a Tip's is a button, the warmth meter's is the meter itself, whose role a button would hide. It must be focusable. */
export function TipOn({ tip, trigger }: { tip: string; trigger: (props: TriggerProps) => ReactNode }) {
  const id = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const [isPinned, setPinned] = useState(false);

  function show() {
    const el = pop.current;
    const anchor = wrap.current?.getBoundingClientRect();
    if (!el || !anchor) return;
    el.togglePopover(true);
    // No positioning library (spec constraint): the box sits under its trigger and is pulled back inside the window.
    const { width, height } = el.getBoundingClientRect();
    const fitsBelow = anchor.bottom + height <= innerHeight;
    el.style.setProperty('--tip-x', `${Math.max(8, Math.min(anchor.left, innerWidth - width - 8))}px`);
    el.style.setProperty('--tip-y', `${fitsBelow ? anchor.bottom : Math.max(8, anchor.top - height)}px`);
  }
  const hide = () => pop.current?.togglePopover(false);

  useEffect(() => {
    if (!isPinned) return;
    const unpin = () => {
      setPinned(false);
      hide();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && unpin();
    const onPointer = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && unpin();
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [isPinned]);

  return (
    <span
      className="tip-wrap"
      ref={wrap}
      onMouseEnter={show}
      onMouseLeave={() => !isPinned && hide()}
      onFocus={show}
      onBlur={() => !isPinned && hide()}
    >
      {trigger({
        id,
        onClick: (e) => {
          if (isPinned) {
            e.preventDefault();
            hide();
          }
          setPinned(!isPinned);
        },
      })}
      <span id={id} className="popover" popover="manual" ref={pop}>
        {tip}
      </span>
    </span>
  );
}

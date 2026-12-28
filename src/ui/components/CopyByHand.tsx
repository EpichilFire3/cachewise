import { useEffect, useRef, type RefObject, type ToggleEvent } from 'react';
import { placeUnder } from '../lib/useTipPopover';

interface CopyByHandProps {
  text: string;
  rows: number;
  cols?: number;
  /** The copy button the box opens under. */
  anchor: RefObject<HTMLElement | null>;
}

/** The text a refused clipboard could not take, selected in a box that opens over the page, so nothing moves. */
export function CopyByHand({ text, rows, cols, anchor }: CopyByHandProps) {
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  // Showing is the DOM's, which only an effect can reach; the box has a size to place only once it is open.
  useEffect(() => {
    box.current?.togglePopover(true);
  }, []);

  function place(e: ToggleEvent<HTMLDivElement>) {
    if (e.newState !== 'open') return;
    if (anchor.current) placeUnder(e.currentTarget, anchor.current.getBoundingClientRect());
    field.current?.focus();
  }

  return (
    <div ref={box} className="popover copy-by-hand" popover="auto" onToggle={place}>
      <label>
        <small>copy it by hand</small>
        <textarea ref={field} readOnly rows={rows} cols={cols} value={text} onFocus={(e) => e.currentTarget.select()} />
      </label>
    </div>
  );
}

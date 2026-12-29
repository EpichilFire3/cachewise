import { useState, type ReactNode } from 'react';

interface CappedProps<T> {
  items: T[];
  /** How many items show before "Show all"; 0 shows none, for a folded line that opens to its items. */
  cap: number;
  /** The list is shown whole whatever the control says, as when a press elsewhere on the page names an item past the cap; it stays open after. */
  isForcedOpen?: boolean;
  children: (shown: T[]) => ReactNode;
}

/** Every capped list (Behaviour 20): the first `cap` items, then one quiet "Show all N" control that opens the rest in place. The control is absent when N is not above the cap (Failure 33), and an open list is not remembered. */
export function Capped<T>({ items, cap, isForcedOpen = false, children }: CappedProps<T>) {
  const [isOpen, setOpen] = useState(false);
  if (isForcedOpen && !isOpen) setOpen(true);
  const isCut = !isOpen && items.length > cap;
  return (
    <>
      {children(isCut ? items.slice(0, cap) : items)}
      {isCut && ' '}
      {isCut && (
        <button type="button" className="quiet" onClick={() => setOpen(true)}>
          Show all {items.length}
        </button>
      )}
    </>
  );
}

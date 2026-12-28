import { useId, useRef, type ReactNode, type Ref, type ToggleEvent } from 'react';
import { Icon } from './Icon';

interface OverflowMenuProps {
  /** The name of the ellipsis button, which has no visible word. */
  label: string;
  ref?: Ref<HTMLButtonElement>;
  /** The secondary actions; `close` shuts the menu once one has taken effect. */
  children: (close: () => void) => ReactNode;
}

/** An ellipsis button opening its actions in the browser's own popover, which closes on Escape and on a press outside and gives the focus back. */
export function OverflowMenu({ label, ref, children }: OverflowMenuProps) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);

  // No positioning library (spec constraint): the box sits under its button, pulled back inside the window.
  function place(e: ToggleEvent<HTMLDivElement>) {
    const box = e.currentTarget;
    const anchor = box.previousElementSibling?.getBoundingClientRect();
    if (e.newState !== 'open' || !anchor) return;
    box.style.setProperty('--menu-x', `${Math.max(8, Math.min(anchor.right - box.offsetWidth, innerWidth - box.offsetWidth - 8))}px`);
    box.style.setProperty('--menu-y', `${Math.max(8, Math.min(anchor.bottom, innerHeight - box.offsetHeight - 8))}px`);
  }

  return (
    <>
      <button type="button" ref={ref} className="icon-button" aria-label={label} popoverTarget={id}>
        <Icon name="ellipsis" />
      </button>
      <div ref={menu} id={id} className="menu" popover="auto" onToggle={place}>
        {children(() => menu.current?.hidePopover())}
      </div>
    </>
  );
}

import { useId, useRef, type ReactNode, type Ref, type ToggleEvent } from 'react';
import { placeUnder } from '../lib/useTipPopover';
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

  function place(e: ToggleEvent<HTMLDivElement>) {
    const anchor = e.currentTarget.previousElementSibling?.getBoundingClientRect();
    if (e.newState === 'open' && anchor) placeUnder(e.currentTarget, anchor, 'end');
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

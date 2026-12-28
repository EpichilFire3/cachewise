import { useId, type ReactNode } from 'react';
import { useDisplayMode } from '../lib/displayMode';
import { useTipPopover } from '../lib/useTipPopover';

interface TipProps {
  /** The exact count and the range behind a rounded figure; empty for a figure with neither, which is then plain text. */
  tip: string;
  /** The figure printed in full, which Accessible shows in place of the rounded one. */
  full?: ReactNode;
  children: ReactNode;
}

/** A rounded figure. In Regular it opens its tooltip on hover, focus and tap; in Accessible the figure is printed in full and there is no trigger. */
export function Tip({ tip, full, children }: TipProps) {
  if (useDisplayMode() === 'accessible') return <>{full ?? children}</>;
  return tip ? <Trigger tip={tip}>{children}</Trigger> : <>{children}</>;
}

/** A span, not a button, so the figure flows and wraps with its sentence. A tap or a press holds the tooltip through a blur; Escape, a tap elsewhere or the pointer leaving closes it. */
function Trigger({ tip, children }: { tip: string; children: ReactNode }) {
  const id = useId();
  const { wrap, pop, isPinned, setPinned, show, hide } = useTipPopover<HTMLSpanElement>();
  const showAtTrigger = () => wrap.current && show(wrap.current.getBoundingClientRect());
  function leave() {
    setPinned(false);
    hide();
  }
  function press() {
    if (isPinned) hide();
    else showAtTrigger();
    setPinned(!isPinned);
  }

  return (
    <span className="tip-wrap" ref={wrap} onMouseEnter={showAtTrigger} onMouseLeave={leave} onFocus={showAtTrigger} onBlur={() => !isPinned && hide()}>
      <span
        role="button"
        tabIndex={0}
        className="tip"
        aria-describedby={id}
        onClick={(e) => {
          // A figure may stand in a summary, which a press on it must not open.
          e.preventDefault();
          press();
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          press();
        }}
      >
        {children}
      </span>
      <span id={id} className="popover" popover="manual" ref={pop}>
        {tip}
      </span>
    </span>
  );
}

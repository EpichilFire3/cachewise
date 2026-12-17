import { useId, type MouseEvent, type ReactNode } from 'react';
import { useTipPopover } from '../lib/useTipPopover';

interface TriggerProps {
  id: string;
  onClick: (e: MouseEvent<HTMLElement>) => void;
}

/** Opens on hover and on focus of its trigger; a click pins it open until Escape or a click elsewhere. The trigger is drawn by the caller, which gives it the id for aria-describedby and the click that pins; a Tip's is a button, the warmth meter's is the meter itself, whose role a button would hide. It must be focusable. */
export function TipOn({ tip, trigger }: { tip: string; trigger: (props: TriggerProps) => ReactNode }) {
  const id = useId();
  const { wrap, pop, isPinned, setPinned, show, hide } = useTipPopover<HTMLSpanElement>();
  const showAtTrigger = () => wrap.current && show(wrap.current.getBoundingClientRect());

  return (
    <span
      className="tip-wrap"
      ref={wrap}
      onMouseEnter={showAtTrigger}
      onMouseLeave={() => !isPinned && hide()}
      onFocus={showAtTrigger}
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

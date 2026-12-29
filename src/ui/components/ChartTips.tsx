import { useId, useRef, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject, type SyntheticEvent } from 'react';
import { useDisplayMode } from '../lib/displayMode';
import { useTipPopover } from '../lib/useTipPopover';

/** What a chart spreads onto one bar, point, mark or marker: it names the tooltip to show and ties the element to the chart's popover. */
interface TriggerAttrs {
  'data-tip'?: string;
  role?: 'img' | 'button';
  'aria-label'?: string;
  'aria-describedby'?: string;
  tabIndex?: number;
  /** Only on the chart's first element, which is the tab stop until another is focused. */
  ref?: (el: SVGElement | null) => void;
}

/** Gives the attributes of one element, by its key and the name a screen reader reads. */
export type Trigger = (key: string, name: string) => TriggerAttrs;

interface ChartTipsProps {
  /** The tooltip of the element drawn under this key, read when it is hovered, focused or pressed; a chart of 150,000 marks keeps no popover or text per element. Absent on a chart whose elements stand for no rounded figure: they keep their names and the arrow keys, and there is no popover. */
  tipOf?: (key: string) => string | undefined;
  /** Makes a press (click, Enter or Space) on an element call this with its key instead of pinning its tooltip, in Accessible too, where no popover opens and the values table holds the figure. */
  onPress?: (key: string) => void;
  /** Draws the chart: `trigger` gives the attributes of one element, `role` the role of the svg that holds them. */
  children: (chart: { role: 'img' | 'group'; trigger: Trigger }) => ReactNode;
}

const keyOf = (e: SyntheticEvent): string | undefined => (e.target as Element).getAttribute?.('data-tip') ?? undefined;
const isTrigger = (node: Node): boolean => (node as Element).getAttribute?.('data-tip') != null;

/** In Regular, a bar, point, mark or marker that has a tooltip opens it in the chart's one popover, on hover, focus and tap, and it closes as a Tip's does. The popover is filled and placed by the element that opens it, so the cost of a chart does not grow with its points. In Accessible the elements carry nothing: the figures are in the Chart values table. */
export function ChartTips({ tipOf, onPress, children }: ChartTipsProps) {
  const id = useId();
  const stop = useRef<Element | null>(null);
  const isAccessible = useDisplayMode() === 'accessible';
  const popoverTip = isAccessible ? undefined : tipOf;
  if (isAccessible && !onPress) return <>{children({ role: 'img', trigger: () => ({}) })}</>;
  // One element is the chart's tab stop and the arrow keys move between the others, so a keyboard crosses a chart of any size in a few presses.
  let isFirst = true;
  const trigger: Trigger = (key, name) => {
    // An element that goes somewhere when pressed says so to a screen reader; one that only shows its tooltip is a picture.
    const attrs: TriggerAttrs = { 'data-tip': key, role: onPress ? 'button' : 'img', 'aria-label': name, tabIndex: -1 };
    if (popoverTip) attrs['aria-describedby'] = id;
    if (!isFirst) return attrs;
    isFirst = false;
    return { ...attrs, tabIndex: 0, ref: (el) => (stop.current = el) };
  };
  // The chart's elements are made here, outside ChartPopover, so its pin state changing does not draw them again.
  return (
    <ChartPopover id={id} tipOf={popoverTip} stop={stop} onPress={onPress}>
      {children({ role: 'group', trigger })}
    </ChartPopover>
  );
}

interface PopoverProps extends Pick<ChartTipsProps, 'tipOf' | 'onPress'> {
  id: string;
  stop: RefObject<Element | null>;
  children: ReactNode;
}

function ChartPopover({ id, tipOf, onPress, stop, children }: PopoverProps) {
  const pinned = useRef<string>(undefined);
  // The popover is the last child of the wrapper: a press on it, like one on an element, leaves the pin.
  const { wrap, pop, isPinned, setPinned, show, hide } = useTipPopover<HTMLDivElement>(
    (el, node) => isTrigger(node) || el.lastElementChild?.contains(node) === true,
  );

  /** Fills the popover from the element the event came from, places it there, and returns the element's key. */
  function showFor(e: SyntheticEvent): string | undefined {
    const key = keyOf(e);
    if (!tipOf) return undefined;
    const text = key === undefined ? undefined : tipOf(key);
    if (!text || !pop.current) {
      // A mark with no tooltip must not be described by the last one's.
      if (pop.current) pop.current.textContent = '';
      hide();
      return undefined;
    }
    // Not a React child: a state change here would draw every element of the chart again.
    pop.current.textContent = text;
    show((e.target as Element).getBoundingClientRect());
    return key;
  }

  function leave() {
    setPinned(false);
    hide();
  }

  function press(e: MouseEvent) {
    const key = keyOf(e);
    if (key === undefined) return;
    if (onPress) return onPress(key);
    if (isPinned && pinned.current === key) return leave();
    pinned.current = showFor(e);
    setPinned(pinned.current !== undefined);
  }

  /** The tab stop follows the focus, so Shift+Tab from a far element leaves the chart. */
  function moveStop(target: Element) {
    stop.current?.setAttribute('tabindex', '-1');
    target.setAttribute('tabindex', '0');
    stop.current = target;
  }

  function step(e: KeyboardEvent) {
    const all = [...(wrap.current?.querySelectorAll<SVGElement>('[data-tip]') ?? [])];
    const at = all.indexOf(e.target as SVGElement);
    const moves: Record<string, number> = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 };
    const key = keyOf(e);
    if (onPress && key !== undefined && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onPress(key);
      return;
    }
    const to = moves[e.key];
    if (at < 0 || to === undefined) return;
    e.preventDefault();
    all[to]?.focus();
  }

  return (
    <div
      className="chart-tips"
      ref={wrap}
      // The popover holds text alone, so the pointer on it is on this node; it stays open there, as a Tip's does.
      onMouseOver={(e) => e.target !== pop.current && showFor(e)}
      onMouseOut={(e) => e.relatedTarget !== pop.current && leave()}
      onFocus={(e) => {
        if (keyOf(e) === undefined) return;
        moveStop(e.target as Element);
        if (!isPinned) showFor(e);
      }}
      onBlur={() => !isPinned && hide()}
      onClick={press}
      onKeyDown={step}
    >
      {children}
      {tipOf && <span id={id} className="popover" popover="manual" ref={pop} />}
    </div>
  );
}

import type { SVGAttributes } from 'react';
import { AXIS_TICKS, axisShare, breakShare, DOT_PX, LEVEL_PX, MAX_LEVELS, OVER_LABEL, SLOTS, stackDots, UNDER_LABEL } from '../lib/timeAxis';
import type { Trigger } from './ChartTips';

/** Cold returns are a filled diamond, warm returns a filled circle and busy breaks an outlined square: shape carries the kind as well as fill. */
export type DotKind = 'warm' | 'cold' | 'busy';

/** One break as the axis draws it, already worded. */
export interface AxisDot {
  key: string;
  minutes: number;
  kind: DotKind;
  /** What a screen reader and the Chart values table call the mark. */
  name: string;
  /** The break in words, for the values table. */
  facts: string;
}

interface DotLayout {
  dots: (AxisDot & { share: number; level: number })[];
  /** The shrink of dots and rows once the stack passes 12 rows. */
  scale: number;
  /** The height of the rows, 12 rows at most. */
  height: number;
}

export function layoutDots(dots: AxisDot[]): DotLayout {
  const shares = dots.map((d) => breakShare(d.minutes));
  const { levels, scale } = stackDots(shares);
  const rows = Math.min(MAX_LEVELS, levels.reduce((top, l) => Math.max(top, l + 1), 0));
  return { dots: dots.map((d, i) => ({ ...d, share: shares[i] ?? 0, level: levels[i] ?? 0 })), scale, height: rows * LEVEL_PX };
}

const PAD = 4;
/** The room below the axis line for the tick labels and the labels of the two end slots. */
export const AXIS_HEIGHT = 48;

/** The two end slots, shaded over the rows of dots, and the axis under them with its ticks and the slots' labels. */
export function Axis({ top, height }: { top: number; height: number }) {
  const bottom = top + height;
  return (
    <>
      {Object.values(SLOTS).map((slot) => (
        <rect key={slot.from} className="slot" x={`${slot.from}%`} width={`${slot.to - slot.from}%`} y={top} height={height} />
      ))}
      <line className="grid" x1="0" x2="100%" y1={bottom} y2={bottom} />
      {AXIS_TICKS.map((t) => (
        <g key={t.minutes}>
          <line className="grid" x1={`${axisShare(t.minutes)}%`} x2={`${axisShare(t.minutes)}%`} y1={bottom} y2={bottom + 4} />
          <text className="axis" x={`${axisShare(t.minutes)}%`} y={bottom + 20} textAnchor="middle">
            {t.label}
          </text>
        </g>
      ))}
      <text className="axis" x="0" y={bottom + 40} textAnchor="start">
        {UNDER_LABEL}
      </text>
      <text className="axis" x="100%" y={bottom + 40} textAnchor="end">
        {OVER_LABEL}
      </text>
    </>
  );
}

const SHAPE = DOT_PX / 2;

/** The mark of a kind at radius `r` about the origin: a circle, a diamond or a square. */
function Mark({ kind, r, ...props }: { kind: DotKind; r: number } & SVGAttributes<SVGElement>) {
  const square = { x: -r * 0.85, y: -r * 0.85, width: r * 1.7, height: r * 1.7 };
  if (kind === 'warm') return <circle r={r} {...props} />;
  return <rect {...square} transform={kind === 'cold' ? 'rotate(45)' : undefined} {...props} />;
}

/** The dots, stacked upward from `bottom`; each is a nested drawing placed by a share of the width, so its shape needs no measurement. The shape is scaled as a whole, its outline too, so a shrunk busy square still clears its neighbours. */
export function Dots({ layout, bottom, trigger }: { layout: DotLayout; bottom: number; trigger: Trigger }) {
  return (
    <>
      {layout.dots.map((d) => (
        <svg key={d.key} x={`${d.share}%`} y={bottom - PAD - (d.level + 0.5) * LEVEL_PX * layout.scale} width="0" height="0" overflow="visible">
          <g transform={`scale(${layout.scale})`}>
            <Mark kind={d.kind} r={SHAPE} className={`dot dot-${d.kind}`} {...trigger(d.key, d.name)} />
          </g>
        </svg>
      ))}
    </>
  );
}

const KINDS: Record<DotKind, string> = { warm: 'Warm return', cold: 'Cold return', busy: 'Busy break' };

/** Lists only the kinds that are drawn; the busy entry says how many busy breaks came back cold, which it draws as busy. */
export function DotLegend({ dots, busyCold }: { dots: AxisDot[]; busyCold: number }) {
  const kinds = (Object.keys(KINDS) as DotKind[]).filter((kind) => dots.some((d) => d.kind === kind));
  return (
    <ul className="legend">
      {kinds.map((kind) => (
        <li key={kind}>
          <svg className="swatch-dot" width={DOT_PX * 2} height={DOT_PX * 2} aria-hidden="true">
            <g transform={`translate(${DOT_PX} ${DOT_PX})`}>
              <Mark kind={kind} r={SHAPE} className={`dot dot-${kind}`} />
            </g>
          </svg>{' '}
          {KINDS[kind]}
          {kind === 'busy' && busyCold > 0 && ` (${busyCold} came back cold)`}
        </li>
      ))}
    </ul>
  );
}

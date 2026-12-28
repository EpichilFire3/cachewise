import { AXIS_TICKS, axisShare, OVER_LABEL, SLOTS, UNDER_LABEL } from '../lib/timeAxis';

/** The room below the axis line for the tick labels and the labels of the two end slots. */
export const AXIS_HEIGHT = 48;

/** The two end slots, shaded over the plot, and the axis under them with its ticks and the slots' labels. */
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

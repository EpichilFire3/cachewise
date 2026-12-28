import type { LengthBin } from '../../core/breaks';
import { axisShare, OVER_LABEL, SLOTS, UNDER_LABEL } from '../lib/timeAxis';
import { formatMinutes } from '../lib/format';
import { ChartTips } from './ChartTips';
import { ChartValues } from './ChartValues';
import { Axis, AXIS_HEIGHT } from './TimeAxis';

/** Room above the bars for the labels of the rules and the count over the tallest bar. */
const TOP = 40;
const PLOT = 96;
/** The share of the width left open between two bars. */
const GAP = 0.4;
const RULES = [
  { minutes: 5, label: '5 min' },
  { minutes: 60, label: '1 h' },
];
const KINDS = [
  { kind: 'warm', word: 'Warm' },
  { kind: 'cold', word: 'Cold' },
] as const;

const nameOf = ({ fromMin, toMin }: LengthBin): string => {
  if (fromMin === 0) return UNDER_LABEL;
  return toMin === null ? OVER_LABEL : `${formatMinutes(fromMin)} to ${formatMinutes(toMin)}`;
};

/** Where a bar starts and ends, as shares of the width: the two open bars fill the axis's end slots. */
function span({ fromMin, toMin }: LengthBin): [number, number] {
  if (fromMin === 0) return [SLOTS.under.from, SLOTS.under.to];
  return toMin === null ? [SLOTS.over.from, SLOTS.over.to] : [axisShare(fromMin), axisShare(toMin)];
}

/** How long the breaks were: one bar for each stretch of the shared time axis, split warm and cold, with a rule where each cache window ends. */
export function BreakBars({ title, bins }: { title: string; bins: LengthBin[] }) {
  const tallest = Math.max(1, ...bins.map((b) => b.warm + b.cold));
  const bottom = TOP + PLOT;
  const heightOf = (count: number): number => (PLOT * count) / tallest;
  return (
    <>
      <ChartTips>
        {({ role, trigger }) => (
          <figure>
            <svg className="time-axis" width="100%" height={bottom + AXIS_HEIGHT} role={role} aria-label={title}>
              <Axis top={TOP} height={PLOT} />
              {RULES.map((rule) => (
                <g key={rule.minutes}>
                  <line className="rule" x1={`${axisShare(rule.minutes)}%`} x2={`${axisShare(rule.minutes)}%`} y1={8} y2={bottom} />
                  <text className="axis" x={`${axisShare(rule.minutes)}%`} dx="4" y={16}>
                    {rule.label}
                  </text>
                </g>
              ))}
              {bins.map((bin) => {
                const [from, to] = span(bin);
                const total = bin.warm + bin.cold;
                if (total === 0) return null;
                return (
                  <g key={bin.fromMin}>
                    {KINDS.filter(({ kind }) => bin[kind] > 0).map(({ kind, word }) => (
                      <rect
                        key={kind}
                        className={`hist hist-${kind}`}
                        x={`${from + GAP / 2}%`}
                        width={`${to - from - GAP}%`}
                        y={bottom - heightOf(kind === 'warm' ? bin.warm : total)}
                        height={heightOf(bin[kind])}
                        {...trigger(`${kind}-${bin.fromMin}`, `${nameOf(bin)}: ${bin[kind]} ${word}`)}
                      />
                    ))}
                    <text className="hist-count" x={`${(from + to) / 2}%`} y={bottom - heightOf(total) - 4} textAnchor="middle">
                      {total}
                    </text>
                  </g>
                );
              })}
            </svg>
            <figcaption>
              <ul className="legend">
                {KINDS.map(({ kind, word }) => (
                  <li key={kind}>
                    <svg className="swatch-bar" width="16" height="16" aria-hidden="true">
                      <rect className={`hist-${kind}`} x="1" y="1" width="14" height="14" />
                    </svg>{' '}
                    {word}
                  </li>
                ))}
              </ul>
            </figcaption>
          </figure>
        )}
      </ChartTips>
      <ChartValues title={title} columns={['Break length', 'Warm', 'Cold']} rows={bins.map((b) => ({ key: String(b.fromMin), cells: [nameOf(b), String(b.warm), String(b.cold)] }))} />
    </>
  );
}

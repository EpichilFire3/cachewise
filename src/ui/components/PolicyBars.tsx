import type { ReactNode } from 'react';
import { ChartTips } from './ChartTips';
import { ChartValues } from './ChartValues';
import { Cue } from './Cue';

/** One setting's bar, with its dollars signed: negative is cheaper and runs right of the centre line, positive is dearer and runs left. */
export interface RankedBar {
  key: string;
  name: string;
  /** The difference in its short form, written above the bar. */
  text: string;
  /** The point difference, where the bar ends. */
  value: number;
  /** The saving in full, for the values table; an option that costs more says "more". */
  full: string;
  /** The range of the difference, shown on hover and focus; empty when its ends print the same. */
  tip: string;
  /** What the setting costs in all, written after its name. */
  total?: ReactNode;
}

interface PolicyBarsProps {
  title: string;
  /** Already ranked, cheapest first. */
  bars: RankedBar[];
}

const HEIGHT = '1.5rem';
// Room at both ends so a bar never touches the edge: positions are shares of the width, so the first render needs no measurement.
const EDGE = 2;
// A difference of exactly zero has no width to hover, so its target is this share of the width across the centre line.
const ZERO_HIT = 3;

/** Ranked horizontal bars from one centre line, each row its own drawing as wide as the panel, so text keeps its size at any width and nothing scrolls sideways. */
export function PolicyBars({ title, bars }: PolicyBarsProps) {
  // The drawing is of the saving, so that longer is better: a bar ends at its difference turned around.
  const ends = bars.map((b) => -b.value);
  const min = Math.min(0, ...ends);
  const max = Math.max(0, ...ends);
  const at = (v: number): number => (max === min ? 50 : EDGE + ((100 - 2 * EDGE) * (v - min)) / (max - min));
  const centre = at(0);
  const percent = (v: number): string => `${at(v)}%`;
  const anchor = centre < 20 ? 'start' : centre > 80 ? 'end' : 'middle';

  const rows = bars.map((b) => ({ key: b.key, cells: [b.name, b.full] }));
  const tipOf = (key: string) => bars.find((b) => b.key === key)?.tip;

  return (
    <>
      <ChartTips tipOf={tipOf}>
        {({ role, trigger }) => (
          <figure>
            <svg className="rank-axis" width="100%" height={HEIGHT} role="img" aria-label="Axis: the centre line is what you did">
              <text className="axis" x={percent(0)} y="70%" textAnchor={anchor}>
                what you did
              </text>
            </svg>
            <ol className="rank">
              {bars.map((b) => (
                <li key={b.key}>
                  <div className="rank-head">
                    <span>
                      {b.name}
                      {b.total !== undefined && <small> {b.total} total</small>}
                    </span>
                    <span className="num">
                      {b.value !== 0 && <Cue kind={b.value < 0 ? 'less' : 'more'} />} {b.text}
                    </span>
                  </div>
                  <svg width="100%" height={HEIGHT} role={role} aria-label={`${b.name}: ${b.text}`}>
                    <line className="centre" x1={percent(0)} x2={percent(0)} y1="0" y2="100%" />
                    <rect
                      className={b.value === 0 ? 'hit' : b.value > 0 ? 'bar dear' : 'bar'}
                      x={b.value === 0 ? `${centre - ZERO_HIT / 2}%` : percent(Math.min(0, -b.value))}
                      width={`${b.value === 0 ? ZERO_HIT : at(Math.max(0, -b.value)) - at(Math.min(0, -b.value))}%`}
                      y="25%"
                      height="50%"
                      {...trigger(b.key, `${b.name}, difference from what you did`)}
                    />
                  </svg>
                </li>
              ))}
            </ol>
            <figcaption>Bars show the saving against what you did. Longer saves more.</figcaption>
          </figure>
        )}
      </ChartTips>
      <ChartValues title={title} columns={['Setting', 'Saving']} rows={rows} />
    </>
  );
}

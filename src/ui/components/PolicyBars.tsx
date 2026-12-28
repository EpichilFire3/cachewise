import { ChartTips } from './ChartTips';
import { ChartValues } from './ChartValues';
import { Cue } from './Cue';

/** One choice's bar, with its dollars signed: negative runs left of the centre line (cheaper), positive right (dearer). */
export interface RankedBar {
  key: string;
  name: string;
  /** Written after the name; a ping policy says here that cachewise does not send it. */
  note: string | null;
  /** Drawn as an outline: the choice cannot be set. */
  isOutline: boolean;
  /** The difference in its short form, written above the bar. */
  text: string;
  /** The point difference, where the bar ends. */
  value: number;
  /** The ends of the difference's range; the whisker is drawn when they differ. */
  low: number;
  high: number;
  rangeText: string;
  /** The difference in full, for the values table. */
  full: string;
  /** The range of the difference, shown on hover and focus; empty when its ends print the same. */
  tip: string;
}

interface PolicyBarsProps {
  title: string;
  /** Already ranked, cheapest first. */
  bars: RankedBar[];
  /** Said after the bars' own caption: what the ping policies among them do. */
  caption?: string;
}

const HEIGHT = '1.5rem';
// Room at both ends so a bar or whisker cap never touches the edge: positions are shares of the width, so the first render needs no measurement.
const EDGE = 2;
// A difference of exactly zero has no width to hover, so its target is this share of the width across the centre line.
const ZERO_HIT = 3;

/** Ranked horizontal bars from one centre line, each row its own drawing as wide as the panel, so text keeps its size at any width and nothing scrolls sideways. */
export function PolicyBars({ title, bars, caption }: PolicyBarsProps) {
  const ends = bars.flatMap((b) => [b.value, b.low, b.high]);
  const min = Math.min(0, ...ends);
  const max = Math.max(0, ...ends);
  const at = (v: number): number => (max === min ? 50 : EDGE + ((100 - 2 * EDGE) * (v - min)) / (max - min));
  const centre = at(0);
  const percent = (v: number): string => `${at(v)}%`;
  const anchor = centre < 20 ? 'start' : centre > 80 ? 'end' : 'middle';

  const rows = bars.flatMap((b) => [
    { key: `bar-${b.key}`, cells: [b.name, 'Difference from what you did', b.full] },
    ...(b.low === b.high ? [] : [{ key: `whisker-${b.key}`, cells: [b.name, 'Price range of the difference', b.rangeText] }]),
  ]);
  const tipOf = (key: string) => bars.find((b) => key === `bar-${b.key}` || key === `whisker-${b.key}`)?.tip;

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
                      {b.note && <small>, {b.note}</small>}
                    </span>
                    <span className="num">
                      {b.value !== 0 && <Cue kind={b.value < 0 ? 'less' : 'more'} />} {b.text}
                    </span>
                  </div>
                  <svg width="100%" height={HEIGHT} role={role} aria-label={`${b.name}: ${b.text}`}>
                    <line className="centre" x1={percent(0)} x2={percent(0)} y1="0" y2="100%" />
                    {b.low !== b.high && (
                      <rect
                        className="hit"
                        x={percent(b.low)}
                        width={`${at(b.high) - at(b.low)}%`}
                        y="0"
                        height="100%"
                        {...trigger(`whisker-${b.key}`, `${b.name}, price range of the difference`)}
                      />
                    )}
                    <rect
                      className={b.value === 0 ? 'hit' : b.isOutline ? 'bar outline' : 'bar'}
                      x={b.value === 0 ? `${centre - ZERO_HIT / 2}%` : percent(Math.min(0, b.value))}
                      width={`${b.value === 0 ? ZERO_HIT : at(Math.max(0, b.value)) - at(Math.min(0, b.value))}%`}
                      y="25%"
                      height="50%"
                      {...trigger(`bar-${b.key}`, `${b.name}, difference from what you did`)}
                    />
                    {b.low !== b.high && (
                      <>
                        <line className="whisker" x1={percent(b.low)} x2={percent(b.high)} y1="50%" y2="50%" />
                        <line className="whisker" x1={percent(b.low)} x2={percent(b.low)} y1="35%" y2="65%" />
                        <line className="whisker" x1={percent(b.high)} x2={percent(b.high)} y1="35%" y2="65%" />
                      </>
                    )}
                  </svg>
                </li>
              ))}
            </ol>
            <figcaption>Each bar runs from the line for what you did to the difference in dollars: left of the line costs less, right of it more. A whisker spans the price range of the difference.{caption && ` ${caption}`}</figcaption>
          </figure>
        )}
      </ChartTips>
      <ChartValues title={title} columns={['Choice', 'Mark', 'Value']} rows={rows} />
    </>
  );
}

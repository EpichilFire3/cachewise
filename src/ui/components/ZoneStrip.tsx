import type { ZoneAction } from '../../core/replayCharts';
import { axisShare } from '../lib/timeAxis';
import { ChartTips } from './ChartTips';
import { ChartValues } from './ChartValues';
import { Axis, AXIS_HEIGHT, DotLegend, Dots, layoutDots, type AxisDot } from './TimeAxis';

/** One zone as the strip draws it, already worded. */
export interface ZoneBar {
  key: string;
  action: ZoneAction;
  /** Its place in the list under the strip. */
  number: number;
  /** The short name written beside the number where it fits. */
  name: string;
  fromMin: number;
  toMin: number;
  tip: string;
  /** What the Chart values table says the zone is. */
  text: string;
}

interface ZoneStripProps {
  title: string;
  zones: ZoneBar[];
  /** Every break, as in the outlast chart; none draws the zones alone. */
  dots: AxisDot[];
  busyCold: number;
}

const LABEL_ROW = 18;
const BAND = 24;
const PAD = 4;
// A name takes about this share of the width for each letter at the text size, with the number and its gap before it: it is written only when the zone is wider.
const NAME_SHARE_PER_LETTER = 1.1;
const NAME_SHARE_EXTRA = 3;

/** The zones of what to do for a gap this long, along the shared time axis, each a stretch with one cheapest action, and under them a dot for every break. */
export function ZoneStrip({ title, zones, dots, busyCold }: ZoneStripProps) {
  const layout = layoutDots(dots);
  const lane = dots.length === 0 ? 0 : layout.height + 2 * PAD;
  const bandBottom = LABEL_ROW + BAND;
  const axisTop = bandBottom + 8;
  const bottom = axisTop + lane;
  const tipOf = (key: string) => [...zones, ...dots].find((d) => d.key === key)?.tip;
  return (
    <>
      <ChartTips tipOf={tipOf}>
        {({ role, trigger }) => (
          <figure>
            <svg className="time-axis" width="100%" height={bottom + AXIS_HEIGHT} role={role} aria-label={title}>
              <Axis top={axisTop} height={lane} />
              {zones.map((z) => {
                const [from, to] = [axisShare(Math.max(1, z.fromMin)), axisShare(z.toMin)];
                const hasName = to - from >= z.name.length * NAME_SHARE_PER_LETTER + NAME_SHARE_EXTRA;
                return (
                  <g key={z.key}>
                    <rect className={`zone zone-${z.action}`} x={`${from}%`} width={`${to - from}%`} y={LABEL_ROW} height={BAND} {...trigger(z.key, z.text)} />
                    <text className="zone-label" x={`${(from + to) / 2}%`} y={LABEL_ROW - 4} textAnchor="middle">
                      {z.number}
                      {hasName && <tspan className="zone-name"> {z.name}</tspan>}
                    </text>
                  </g>
                );
              })}
              <Dots layout={layout} bottom={bottom} trigger={trigger} />
            </svg>
            {dots.length > 0 && (
              <figcaption>
                <DotLegend dots={dots} busyCold={busyCold} />
              </figcaption>
            )}
          </figure>
        )}
      </ChartTips>
      <ChartValues
        title={title}
        columns={['Mark', 'Inputs']}
        rows={[...zones.map((z) => ({ key: z.key, cells: [z.text, z.tip] })), ...dots.map((d) => ({ key: d.key, cells: [d.name, d.tip] }))]}
      />
    </>
  );
}

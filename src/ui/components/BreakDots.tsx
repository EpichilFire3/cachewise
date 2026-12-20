import { axisShare } from '../lib/timeAxis';
import { ChartTips } from './ChartTips';
import { ChartValues } from './ChartValues';
import { Axis, AXIS_HEIGHT, DotLegend, Dots, layoutDots, type AxisDot } from './TimeAxis';

interface BreakDotsProps {
  title: string;
  dots: AxisDot[];
  /** How many busy breaks came back cold, for the legend's busy entry. */
  busyCold: number;
}

const TOP = 24;
const PAD = 4;
const RULES = [
  { minutes: 5, label: '5 minutes' },
  { minutes: 60, label: '1 hour' },
];

/** One dot per break on the shared time axis, stacked upward so none covers another, with a rule where each cache window ends. */
export function BreakDots({ title, dots, busyCold }: BreakDotsProps) {
  const layout = layoutDots(dots);
  const lane = layout.height + 2 * PAD;
  const bottom = TOP + lane;
  const tipOf = (key: string) => dots.find((d) => d.key === key)?.tip;
  return (
    <>
      <ChartTips tipOf={tipOf}>
        {({ role, trigger }) => (
          <figure>
            <svg className="time-axis" width="100%" height={bottom + AXIS_HEIGHT} role={role} aria-label={title}>
              <Axis top={TOP} height={lane} />
              {RULES.map((rule) => (
                <g key={rule.minutes}>
                  <line className="rule" x1={`${axisShare(rule.minutes)}%`} x2={`${axisShare(rule.minutes)}%`} y1={TOP - 8} y2={bottom} />
                  <text className="axis" x={`${axisShare(rule.minutes)}%`} dx="4" y={TOP - 10}>
                    {rule.label}
                  </text>
                </g>
              ))}
              <Dots layout={layout} bottom={bottom} trigger={trigger} />
            </svg>
            <figcaption>
              <DotLegend dots={dots} busyCold={busyCold} />
            </figcaption>
          </figure>
        )}
      </ChartTips>
      <ChartValues title={title} columns={['Break', 'Inputs']} rows={dots.map((d) => ({ key: d.key, cells: [d.name, d.tip] }))} />
    </>
  );
}

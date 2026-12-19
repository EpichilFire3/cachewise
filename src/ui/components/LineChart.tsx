import { ChartEmpty } from './ChartEmpty';
import { ChartTips } from './ChartTips';
import { ChartValues } from './ChartValues';

const [W, H] = [1000, 340];
// Room for the widest axis label at body size: a y label on the left, half an x label on the right (Replay's day
// and time, Thu 17 Dec 23:28, is the widest).
const PAD = { left: 100, right: 68, top: 12, bottom: 44 };
const TICKS = 5;

interface ChartPoint {
  x: number;
  y: number;
  /** The inputs of this number, shown on hover. */
  tip: string;
  /** What the point's figure reads as in the values table and in a reference line's label; the y axis's formatY when absent. */
  value?: string;
}

interface ChartSeries {
  id: string;
  label: string;
  points: ChartPoint[];
}

interface ChartMark {
  x: number;
  tip: string;
}

interface ChartMarker {
  x: number;
  y: number;
  /** Written beside the marker. */
  label: string;
  /** The inputs of the marked number, shown on hover. */
  tip: string;
}

interface LineChartProps {
  title: string;
  series: ChartSeries[];
  formatX: (x: number) => string;
  formatY: (y: number) => string;
  /** The y axis's tick labels, given the largest amount on the axis; formatY when absent. */
  formatYAxis?: (extent: number) => (y: number) => string;
  /** Ticks drawn on the x axis, for example the user's own away gaps. */
  marks?: ChartMark[];
  /** Draw the line y = 0. */
  zeroLine?: boolean;
  /** A vertical line with a dot on the curve at one x, for a value the reader moves. */
  marker?: ChartMarker;
  /** The id of a reference series the y axis does not fit: where it runs past the others it is clipped at the top edge and its top value is written there. */
  reference?: string;
}

export function LineChart({ title, series, formatX, formatY, formatYAxis, marks = [], zeroLine = false, marker, reference }: LineChartProps) {
  const points = series.flatMap((s) => s.points);
  if (points.length === 0) return <ChartEmpty />;
  const xs = points.map((p) => p.x);
  const ys = series.filter((s) => s.id !== reference).flatMap((s) => s.points.map((p) => p.y));
  const referencePoints = series.filter((s) => s.id === reference).flatMap((s) => s.points);
  const referenceTop = Math.max(...referencePoints.map((p) => p.y));
  const x0 = xs.reduce((min, x) => Math.min(min, x), Infinity);
  const x1 = xs.reduce((max, x) => Math.max(max, x), -Infinity);
  const y0 = ys.reduce((min, y) => Math.min(min, y), 0);
  const y1 = ys.reduce((max, y) => Math.max(max, y), 0);
  const sx = (x: number) => PAD.left + (x1 === x0 ? 0 : ((x - x0) / (x1 - x0)) * (W - PAD.left - PAD.right));
  const sy = (y: number) => H - PAD.bottom - (y1 === y0 ? 0 : ((y - y0) / (y1 - y0)) * (H - PAD.top - PAD.bottom));
  const ticks = Array.from({ length: TICKS + 1 }, (_, i) => i / TICKS);
  const formatTick = formatYAxis ? formatYAxis(Math.max(Math.abs(y0), Math.abs(y1))) : formatY;
  // The label turns to the left of the marker near the right edge, where it would run off the chart.
  const isClipped = referenceTop > y1;
  const top = referencePoints.find((p) => p.y === referenceTop);
  const isFarSide = marker !== undefined && marker.x - x0 > 0.75 * (x1 - x0);

  const rows = [
    ...series.flatMap((s) => s.points.map((p, j) => ({ key: `${s.id}-${j}`, cells: [s.label, formatX(p.x), p.value ?? formatY(p.y), p.tip] }))),
    ...marks.map((m, i) => ({ key: `mark-${i}`, cells: ['Tick on the x axis', formatX(m.x), '', m.tip] })),
    ...(marker ? [{ key: 'marker', cells: ['Marker', formatX(marker.x), marker.label, marker.tip] }] : []),
  ];

  // Looked up when an element is hovered, so a chart of 150,000 points builds no map of them.
  const tipOf = (key: string) => rows.find((r) => r.key === key)?.cells.at(-1);

  return (
    <>
      <ChartTips tipOf={tipOf}>
        {({ role, trigger }) => (
          <figure>
            <div className="scroll">
              <svg viewBox={`0 0 ${W} ${H}`} role={role} aria-label={title} className="chart">
                {ticks.map((f) => (
                  <g key={f}>
                    <line className="grid" x1={PAD.left} x2={W - PAD.right} y1={sy(y0 + f * (y1 - y0))} y2={sy(y0 + f * (y1 - y0))} />
                    <text className="axis" x={PAD.left - 6} y={sy(y0 + f * (y1 - y0))} textAnchor="end" dominantBaseline="middle">
                      {formatTick(y0 + f * (y1 - y0))}
                    </text>
                    <text className="axis" x={sx(x0 + f * (x1 - x0))} y={H - PAD.bottom + 24} textAnchor="middle">
                      {formatX(x0 + f * (x1 - x0))}
                    </text>
                  </g>
                ))}
                {isClipped && (
                  <clipPath id={`clip-${reference}`}>
                    <rect x={PAD.left} y={PAD.top} width={W - PAD.left - PAD.right} height={H - PAD.top - PAD.bottom} />
                  </clipPath>
                )}
                {zeroLine && <line className="zero" x1={PAD.left} x2={W - PAD.right} y1={sy(0)} y2={sy(0)} />}
                {marks.map((m, i) => (
                  <line key={`${m.x}-${i}`} className="mark" x1={sx(m.x)} x2={sx(m.x)} y1={H - PAD.bottom} y2={H - PAD.bottom - 8} {...trigger(`mark-${i}`, 'Tick on the x axis')} />
                ))}
                {series.map((s, i) => (
                  <g key={s.id} className={`series-${i}`} clipPath={isClipped && s.id === reference ? `url(#clip-${reference})` : undefined}>
                    <polyline className="line" points={s.points.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')} />
                    {s.points.map((p, j) => (
                      <circle key={j} className="hit" cx={sx(p.x)} cy={sy(p.y)} r={4} {...trigger(`${s.id}-${j}`, s.label)} />
                    ))}
                  </g>
                ))}
                {isClipped && (
                  <text className="axis" x={PAD.left + 6} y={PAD.top + 16}>
                    {series.find((s) => s.id === reference)?.label} {top?.value ?? formatY(referenceTop)}
                  </text>
                )}
                {marker && (
                  <>
                    <line className="marker" x1={sx(marker.x)} x2={sx(marker.x)} y1={PAD.top} y2={H - PAD.bottom} />
                    <circle className="marker-dot" cx={sx(marker.x)} cy={sy(marker.y)} r={5} {...trigger('marker', 'Marker')} />
                    <text className="marker-label" x={sx(marker.x) + (isFarSide ? -10 : 10)} y={PAD.top + 16} textAnchor={isFarSide ? 'end' : 'start'}>
                      {marker.label}
                    </text>
                  </>
                )}
              </svg>
            </div>
            <figcaption>
              <ul className="legend">
                {series.map((s, i) => (
                  <li key={s.id} className={`series-${i}`}>
                    <span className="swatch" /> {s.label}
                  </li>
                ))}
              </ul>
            </figcaption>
          </figure>
        )}
      </ChartTips>
      <ChartValues title={title} columns={['Series', 'At', 'Value', 'Inputs']} rows={rows} />
    </>
  );
}

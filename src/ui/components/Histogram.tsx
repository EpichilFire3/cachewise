import { ChartEmpty } from './ChartEmpty';
import { ChartTips } from './ChartTips';
import { ChartValues } from './ChartValues';

const [W, H] = [1000, 300];
// Bin labels at body size are wider than a bin, so alternate ones drop to a second row.
const PAD = { left: 44, right: 16, top: 12, bottom: 58 };
const LABEL_ROW = 20;

interface Bar {
  label: string;
  nonBusy: { value: number; tip: string };
  busy: { value: number; tip: string };
}

interface HistogramProps {
  title: string;
  bars: Bar[];
}

export function Histogram({ title, bars }: HistogramProps) {
  if (bars.length === 0) return <ChartEmpty />;
  const top = Math.max(1, ...bars.flatMap((b) => [b.nonBusy.value, b.busy.value]));
  const slot = (W - PAD.left - PAD.right) / bars.length;
  const height = (v: number) => (v / top) * (H - PAD.top - PAD.bottom);

  const rows = bars.flatMap((b) => [
    { key: `${b.label}-nonBusy`, cells: [b.label, 'Non-busy', String(b.nonBusy.value), b.nonBusy.tip] },
    { key: `${b.label}-busy`, cells: [b.label, 'Busy', String(b.busy.value), b.busy.tip] },
  ]);

  const tipOf = (key: string) => rows.find((r) => r.key === key)?.cells.at(-1);

  return (
    <>
      <ChartTips tipOf={tipOf}>
        {({ role, trigger }) => (
          <figure>
            <div className="scroll">
              <svg viewBox={`0 0 ${W} ${H}`} role={role} aria-label={title} className="chart">
                <line className="grid" x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} />
                <text className="axis" x={PAD.left - 6} y={PAD.top} textAnchor="end" dominantBaseline="middle">
                  {top}
                </text>
                {bars.map((b, i) => (
                  <g key={b.label} transform={`translate(${PAD.left + i * slot}, 0)`}>
                    {([['nonBusy', b.nonBusy], ['busy', b.busy]] as const).map(([kind, bar], j) => (
                      <rect
                        key={kind}
                        className={`bar series-${j}`}
                        x={slot * 0.1 + j * slot * 0.4}
                        width={slot * 0.4}
                        y={H - PAD.bottom - height(bar.value)}
                        height={height(bar.value)}
                        {...trigger(`${b.label}-${kind}`, `${b.label} minutes, ${kind === 'busy' ? 'busy' : 'non-busy'} away gaps`)}
                      />
                    ))}
                    <text className="axis" x={slot / 2} y={H - PAD.bottom + 16 + (i % 2) * LABEL_ROW} textAnchor="middle">
                      {b.label}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
            <figcaption>
              <ul className="legend">
                <li className="series-0">
                  <span className="swatch" /> Non-busy away gaps
                </li>
                <li className="series-1">
                  <span className="swatch" /> Busy away gaps
                </li>
              </ul>
            </figcaption>
          </figure>
        )}
      </ChartTips>
      <ChartValues title={title} columns={['Minutes', 'Away gaps', 'Count', 'Inputs']} rows={rows} />
    </>
  );
}

import type { Money } from '../../core/pricing';
import { formatDuration, formatPrice } from '../lib/format';

const [W, H] = [720, 300];
const PAD = { left: 100, right: 52, top: 12, bottom: 44 };
const TICKS = 4;
const MINUTE_MS = 60_000;

interface CostGraphProps {
  /** The window in minutes: reads up to and including it, writes after. The axis runs to twice this. */
  windowMinutes: number;
  /** The prefix's price when it is read from cache, and when it is written again. */
  read: Money;
  write: Money;
  /** The slider's time away in minutes, where the marker stands. */
  awayMinutes: number;
}

/** The cost of the next message's prefix against time away: the read price up to the window, the write price after, one jump between. Output tokens are left out. */
export function CostGraph({ windowMinutes, read, write, awayMinutes }: CostGraphProps) {
  const [end, top] = [2 * windowMinutes, Math.max(read.point, write.point)];
  const price = (v: number) => formatPrice({ point: v, low: v, high: v });
  const sx = (m: number) => PAD.left + (m / end) * (W - PAD.left - PAD.right);
  const sy = (v: number) => H - PAD.bottom - (top === 0 ? 0 : (v / top) * (H - PAD.top - PAD.bottom));
  const now = awayMinutes <= windowMinutes ? read : write;
  const sideEnd = awayMinutes > windowMinutes * 1.5;
  const ticks = Array.from({ length: TICKS + 1 }, (_, i) => i / TICKS);

  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cost of the next message's prefix against time away" className="chart">
        {ticks.map((f) => (
          <g key={f}>
            <line className="grid" x1={PAD.left} x2={W - PAD.right} y1={sy(f * top)} y2={sy(f * top)} />
            <text className="axis" x={PAD.left - 6} y={sy(f * top)} textAnchor="end" dominantBaseline="middle">
              {price(f * top)}
            </text>
            <text className="axis" x={sx(f * end)} y={H - PAD.bottom + 24} textAnchor="middle">
              {formatDuration(f * end * MINUTE_MS)}
            </text>
          </g>
        ))}
        <path className="line cost" d={`M${sx(0)},${sy(read.point)} H${sx(windowMinutes)} V${sy(write.point)} H${sx(end)}`}>
          <title>{`read price ${formatPrice(read)} up to and including ${formatDuration(windowMinutes * MINUTE_MS)}, write price ${formatPrice(write)} after`}</title>
        </path>
        <line className="marker" x1={sx(awayMinutes)} x2={sx(awayMinutes)} y1={PAD.top} y2={H - PAD.bottom} />
        <circle className="marker-dot" cx={sx(awayMinutes)} cy={sy(now.point)} r={5}>
          <title>{`${formatDuration(awayMinutes * MINUTE_MS)} away: ${formatPrice(now)}`}</title>
        </circle>
        <text className="marker-label" x={sx(awayMinutes) + (sideEnd ? -10 : 10)} y={PAD.top + 16} textAnchor={sideEnd ? 'end' : 'start'}>
          {formatPrice(now)}
        </text>
      </svg>
      <figcaption>Output tokens are left out: this is the prefix alone.</figcaption>
    </figure>
  );
}

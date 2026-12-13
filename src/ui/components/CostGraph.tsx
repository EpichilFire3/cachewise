import { awayRange } from '../../core/howItWorks';
import { isWithin, MINUTE } from '../../core/keepWarm';
import type { Money } from '../../core/pricing';
import { formatDuration, formatMoney, usd } from '../lib/format';
import { LineChart } from './LineChart';

interface CostGraphProps {
  /** The window in minutes: reads up to and including it, writes after. The axis runs to twice this. */
  windowMinutes: number;
  /** The prefix's price when it is read from cache, and when it is written again. */
  read: Money;
  write: Money;
  /** The slider's time away in minutes, where the marker stands. */
  awayMinutes: number;
  /** The prefix, model and prices behind the two costs, for their hover. */
  inputs?: string;
}

const formatMinutes = (m: number): string => formatDuration(m * MINUTE);

/** The cost of the next message's prefix against time away: the read price up to the window, the write price after, one jump between. Output tokens are left out. */
export function CostGraph({ windowMinutes, read, write, awayMinutes, inputs = '' }: CostGraphProps) {
  const now = isWithin(awayMinutes * MINUTE, windowMinutes * MINUTE) ? read : write;
  const readTip = `read price ${formatMoney(read)} up to and including ${formatMinutes(windowMinutes)}\n${inputs}`;
  const writeTip = `write price ${formatMoney(write)} after ${formatMinutes(windowMinutes)}\n${inputs}`;
  const series = [
    {
      id: 'cost',
      label: "Cost of the next message's prefix",
      points: [
        { x: 0, y: read.point, tip: readTip },
        { x: windowMinutes, y: read.point, tip: readTip },
        { x: windowMinutes, y: write.point, tip: writeTip },
        { x: awayRange(windowMinutes), y: write.point, tip: writeTip },
      ],
    },
  ];
  const marker = { x: awayMinutes, y: now.point, label: formatMoney(now, 2), tip: `${formatMinutes(awayMinutes)} away: ${formatMoney(now)}\n${inputs}` };

  return (
    <>
      <LineChart title="Cost of the next message's prefix against time away" series={series} formatX={formatMinutes} formatY={usd} marker={marker} />
      <p>Output tokens are left out: this is the prefix alone.</p>
    </>
  );
}

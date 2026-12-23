import { awayRange } from '../../core/howItWorks';
import { isWithin, MINUTE } from '../../core/keepWarm';
import type { Money } from '../../core/pricing';
import { formatMinutes } from '../lib/format';
import { costStatement, usd, usdScale } from '../../core/wording';
import { LineChart } from './LineChart';

interface CostGraphProps {
  /** The window in minutes: reads up to and including it, writes after. The axis runs to twice this. */
  windowMinutes: number;
  /** The prefix's price when it is read from cache, and when it is written again. */
  read: Money;
  write: Money;
  /** The prefix's tokens, which both prices are for. */
  tokens: number;
  /** The slider's time away in minutes, where the marker stands. */
  awayMinutes: number;
  /** The prefix, model and prices behind the two costs, for their hover. */
  inputs?: string;
}

/** The cost of the next message's prefix against time away: the read price up to the window, the write price after, one jump between. Output tokens are left out. */
export function CostGraph({ windowMinutes, read, write, awayMinutes, tokens, inputs = '' }: CostGraphProps) {
  const now = isWithin(awayMinutes * MINUTE, windowMinutes * MINUTE) ? read : write;
  const stated = (cost: Money): string => costStatement(tokens, cost, { form: 'short' });
  const [readCost, writeCost] = [stated(read), stated(write)];
  const readTip = `up to and including ${formatMinutes(windowMinutes)}, a read: ${readCost}\n${inputs}`;
  const writeTip = `after ${formatMinutes(windowMinutes)}, a write: ${writeCost}\n${inputs}`;
  const series = [
    {
      id: 'cost',
      label: 'Cost of the conversation for the next message',
      points: [
        { x: 0, y: read.point, value: readCost, tip: readTip },
        { x: windowMinutes, y: read.point, value: readCost, tip: readTip },
        { x: windowMinutes, y: write.point, value: writeCost, tip: writeTip },
        { x: awayRange(windowMinutes), y: write.point, value: writeCost, tip: writeTip },
      ],
    },
  ];
  const marker = { x: awayMinutes, y: now.point, label: costStatement(tokens, now, { form: 'short', decimals: 2 }), tip: `${formatMinutes(awayMinutes)} away: ${stated(now)}\n${inputs}` };

  return (
    <>
      <LineChart title="Cost of the conversation for the next message against time away" series={series} formatX={formatMinutes} formatY={usd} formatYAxis={usdScale} marker={marker} />
      <p>Output tokens are left out: this is the conversation alone, not the reply.</p>
    </>
  );
}

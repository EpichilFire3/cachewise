import { awayRange } from '../../core/howItWorks';
import { isWithin, MINUTE } from '../../core/keepWarm';
import type { Money } from '../../core/pricing';
import { formatMinutes } from '../lib/format';
import { costStatement, estimate, figureTip, usd } from '../../core/wording';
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
}

/** The cost of the next message's prefix against time away: the read price up to the window, the write price after, one jump between. Output tokens are left out. */
export function CostGraph({ windowMinutes, read, write, awayMinutes, tokens }: CostGraphProps) {
  const now = isWithin(awayMinutes * MINUTE, windowMinutes * MINUTE) ? read : write;
  const point = (x: number, cost: Money) => ({ x, y: cost.point, value: costStatement(tokens, cost, { exact: true }), tip: '' });
  const series = [
    {
      id: 'cost',
      label: 'Cost of the conversation for the next message',
      points: [point(0, read), point(windowMinutes, read), point(windowMinutes, write), point(awayRange(windowMinutes), write)],
    },
  ];
  const { value } = point(awayMinutes, now);
  const marker = { x: awayMinutes, y: now.point, label: estimate(now.point), value, tip: figureTip(null, now) };

  return (
    <>
      <LineChart title="Cost of the conversation for the next message against time away" series={series} formatX={formatMinutes} formatY={usd} marker={marker} />
      <p>Output tokens are left out: this is the conversation alone, not the reply.</p>
    </>
  );
}

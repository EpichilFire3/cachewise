import { describe, expect, it } from 'vitest';
import { buildCharts, type ClosedAway } from '../core/replayCharts';
import { T0 } from './jsonl';
import { MIN, PREFIX, PRICES, REPLAY_MODEL, times } from './replayFixtures';

// Spec Behaviour 17 and 18. PRICE: input 1 and output 5 per million, write 5m x1.25, read x0.1.
// At the 100,000 median prefix: penalty (1.25 - 0.1) x 100,000 / 1e6 = 0.115; ping cost
// 100,000 x 0.1 / 1e6 + 10 x 5 / 1e6 = 0.01005.

const atPrefix = [{ prefix: PREFIX, model: REPLAY_MODEL }];

function closedGaps(durationsMs: number[], busy: boolean): ClosedAway[] {
  return durationsMs.map((durationMs, k) => ({ end: T0 + (k + 1) * 24 * 60 * MIN, durationMs, busy }));
}

describe('buildCharts', () => {
  it('prices the penalty as the 5-minute write rate over the read rate on the median prefix', () => {
    const charts = buildCharts([], atPrefix, PRICES);

    expect(charts.penalty).toBeCloseTo(0.115, 9);
  });

  it('prices a ping as a read of the median prefix plus 10 output tokens', () => {
    const charts = buildCharts([], atPrefix, PRICES);

    expect(charts.pingCost).toBeCloseTo(0.01005, 9);
  });

  it('takes the median prefix of the priced requests', () => {
    const priced = [
      { prefix: 10, model: REPLAY_MODEL },
      { prefix: 300_000, model: REPLAY_MODEL },
      { prefix: 100_000, model: REPLAY_MODEL },
    ];

    const charts = buildCharts([], priced, PRICES);

    expect(charts.median?.tokens).toBe(100_000);
  });

  it('gives no median prefix when no request is priced', () => {
    const charts = buildCharts([], [], PRICES);

    expect(charts.median).toBeNull();
  });

  it('draws the break-even curve from 0 to 8 hours', () => {
    const charts = buildCharts([], atPrefix, PRICES);

    expect([charts.breakEven[0]?.minutes, charts.breakEven[charts.breakEven.length - 1]?.minutes]).toEqual([0, 480]);
  });

  // Behaviour 16: pings at 4.5 x k minutes; 4.5 x 106 = 477 < 480 < 481.5 = 4.5 x 107.
  it('counts 106 fixed pings at the 8-hour end of the break-even curve', () => {
    const charts = buildCharts([], atPrefix, PRICES);

    expect(charts.breakEven[charts.breakEven.length - 1]?.pings).toBe(106);
  });

  // A 10-minute non-busy gap is in range, a 20-minute busy gap is not marked, a 9-hour non-busy gap is past 8 hours.
  const marked = (): ClosedAway[] => [...closedGaps([10 * MIN, 540 * MIN], false), ...closedGaps([20 * MIN], true)];

  it('marks the non-busy away gaps within range on the break-even axis', () => {
    const charts = buildCharts(marked(), atPrefix, PRICES);

    expect(charts.awayMarks).toEqual([10]);
  });

  it('counts the non-busy away gaps beyond the break-even range', () => {
    const charts = buildCharts(marked(), atPrefix, PRICES);

    expect(charts.awayBeyondRange).toBe(1);
  });

  it('counts non-busy and busy away gaps as separate histogram series', () => {
    const closed = [...closedGaps([3 * MIN, 40 * MIN], false), ...closedGaps([15 * MIN], true)];

    const charts = buildCharts(closed, atPrefix, PRICES);

    const sums = charts.histogram.reduce((acc, bin) => ({ nonBusy: acc.nonBusy + bin.nonBusy, busy: acc.busy + bin.busy }), { nonBusy: 0, busy: 0 });
    expect(sums).toEqual({ nonBusy: 2, busy: 1 });
  });

  // Behaviour 17 and Failure 45: fewer than 30 entries in the non-busy history give no ping.
  const emptyRows: { name: string; closed: ClosedAway[] }[] = [
    { name: '29 non-busy away gaps', closed: closedGaps(times(29, 7.5 * MIN), false) },
    { name: '29 non-busy and 1 busy away gap', closed: [...closedGaps(times(29, 7.5 * MIN), false), ...closedGaps([7.5 * MIN], true)] },
  ];

  it.each(emptyRows)('draws no next-ping curve with $name', ({ closed }) => {
    const charts = buildCharts(closed, atPrefix, PRICES);

    expect(charts.nextPing).toEqual([]);
  });

  // Every gap lasted 7.5 minutes: at any t from 2.5 to 7.5 minutes all open gaps end within 5 minutes.
  const thirty = (): ClosedAway[] => closedGaps(times(30, 7.5 * MIN), false);

  it('draws a next-ping probability of 1 when every past non-busy away gap lasted 7.5 minutes', () => {
    const charts = buildCharts(thirty(), atPrefix, PRICES);

    expect(Math.max(...charts.nextPing.map((p) => p.probability))).toBeCloseTo(1, 9);
  });

  it('gives each next-ping point the value P x penalty minus the ping cost', () => {
    const charts = buildCharts(thirty(), atPrefix, PRICES);

    expect(charts.nextPing.map((p) => p.value)).toEqual(charts.nextPing.map((p) => expect.closeTo(p.probability * 0.115 - 0.01005, 9)));
  });
});

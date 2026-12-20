import { describe, expect, it } from 'vitest';
import { replayHistory } from '../core/replay';
import { buildCharts, type ClosedAway } from '../core/replayCharts';
import { T0 } from './jsonl';
import { awaySession, MIN, PREFIX, PRICES, REPLAY_MODEL, times } from './replayFixtures';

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

  // Spec e4 Behaviour 12: "A zone is a stretch of gap lengths with one cheapest action, taken from the lower
  // envelope of the three costs the replay computes today for a gap at the median prefix". One gap costs: on the
  // 5-minute window a read, 0.01, up to 5 minutes and a write, 0.125, past it; on the 1-hour window 0.01 up to an
  // hour and 0.2 past it; with fixed pings 0.01 and 0.01005 a ping, 13 of them past an hour, 0.14065. A tie goes
  // to doing nothing first, then to the window.
  it('splits the gap lengths from 0 to 8 hours into the stretches each cheapest action covers', () => {
    const charts = buildCharts([], atPrefix, PRICES);

    expect(charts.zones.map(({ action, fromMin, toMin, costs }) => ({ action, fromMin, toMin, costs }))).toEqual([
      { action: 'nothing', fromMin: 0, toMin: 5, costs: [expect.closeTo(0.01, 9), expect.closeTo(0.01, 9)] },
      { action: 'oneHour', fromMin: 5, toMin: 60, costs: [expect.closeTo(0.01, 9), expect.closeTo(0.01, 9)] },
      { action: 'cold', fromMin: 60, toMin: 480, costs: [expect.closeTo(0.125, 9), expect.closeTo(0.125, 9)] },
    ]);
  });

  // Behaviour 16: pings at 4.5 x k minutes; 4.5 x 106 = 477 < 480 < 481.5 = 4.5 x 107.
  it('counts 106 fixed pings at the 8-hour end of the last zone', () => {
    const charts = buildCharts([], atPrefix, PRICES);

    expect(charts.zones.at(-1)?.pings[1]).toBe(106);
  });

  // Spec e4 Behaviour 17: "The chart draws one dot per break". A 10-minute break is on the axis, a 9-hour one is past
  // its 8 hours, and both are in what the charts draw.
  const breakMinutes = (): number[] =>
    replayHistory([awaySession([10 * MIN, 540 * MIN])], PRICES)
      .breaks.map((b) => b.durationMs / MIN)
      .sort((a, b) => a - b);

  it('gives the charts the break within the 8 hours of the axis', () => {
    expect(breakMinutes().filter((minutes) => minutes <= 480)).toEqual([10]);
  });

  it('gives the charts the break beyond the 8 hours of the axis', () => {
    expect(breakMinutes().filter((minutes) => minutes > 480)).toEqual([540]);
  });

  it('counts the non-busy away gaps apart from the busy ones', () => {
    const closed = [...closedGaps([3 * MIN, 40 * MIN], false), ...closedGaps([15 * MIN], true)];

    const charts = buildCharts(closed, atPrefix, PRICES);

    expect(charts.nonBusyCount).toBe(2);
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

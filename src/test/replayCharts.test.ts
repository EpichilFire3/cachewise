import { describe, expect, it } from 'vitest';
import { replayHistory } from '../core/replay';
import { medianOf, priceWriteOverRead } from '../core/replayCharts';
import { awaySession, MIN, PREFIX, PRICE, PRICES, REPLAY_MODEL } from './replayFixtures';

// What What-if's break panel is made of (spec Behaviour 59): the price of one return at the median prefix, and every
// break of the history. PRICE: input 1 per million, write 5m x1.25, write 1h x2, read x0.1.

describe('the median prefix', () => {
  it('is the middle one of the priced requests', () => {
    const priced = [
      { prefix: 10, model: REPLAY_MODEL },
      { prefix: 300_000, model: REPLAY_MODEL },
      { prefix: 100_000, model: REPLAY_MODEL },
    ];

    expect(medianOf(priced, PRICES)?.tokens).toBe(100_000);
  });

  it('is absent when no request is priced', () => {
    expect(medianOf([], PRICES)).toBeNull();
  });
});

describe('the price of one return', () => {
  // 100,000 tokens: read 0.01; written 0.125 for 5 minutes and 0.2 for 1 hour.
  const rows: { window: '5m' | '1h'; write: number; extra: number }[] = [
    { window: '5m', write: 0.125, extra: 0.115 },
    { window: '1h', write: 0.2, extra: 0.19 },
  ];

  it.each(rows)('is a read, a write on the $window window and the difference of the two', ({ window, write, extra }) => {
    const cost = priceWriteOverRead(PREFIX, window, PRICE);

    expect({ read: cost.read.point, write: cost.write.point, extra: cost.extra.point }).toEqual({
      read: expect.closeTo(0.01, 9),
      write: expect.closeTo(write, 9),
      extra: expect.closeTo(extra, 9),
    });
  });
});

// A 10-minute break is on the time axis, a 9-hour one is past its 8 hours, and both are breaks of the history.
describe('the breaks of the replay answer', () => {
  it('hold the one within the 8 hours of the axis and the one beyond them', () => {
    const minutes = replayHistory([awaySession([10 * MIN, 540 * MIN])], PRICES).breaks.map((b) => b.durationMs / MIN);

    expect(minutes.sort((a, b) => a - b)).toEqual([10, 540]);
  });
});

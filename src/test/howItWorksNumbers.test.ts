import { describe, expect, it } from 'vitest';
import { EXAMPLE, maxAway, prefixCost, warmthAfter, type HowItWorks } from '../core/howItWorks';
import type { Window } from '../core/pricing';
import { replayHistory, type ReplayResult } from '../core/replay';
import { heatColour } from '../ui/lib/heat';
import { assistant, T0 } from './jsonl';
import { MIN, PRICE, PRICES, REPLAY_MODEL, req, session } from './replayFixtures';

// Spec Behaviour 22 (the screen's numbers come from the request at the median prefix, the one the
// Replay curves use), 23 (the slider's range), 24 (the heat ramp from warm to cold), 25 (read price up
// to and including the window, write price after it), 26 (the requests of that request's timeline) and
// Failure 40 (the example numbers). At $5 per million input tokens a 100,000-token prefix reads for
// 0.1 x $0.50 = $0.05 and is written for 2 x $0.50 = $1.00 on the 1-hour window, 1.25 x 0.50 = 0.625 on
// the 5-minute one.

function how(window: Window): HowItWorks {
  return { tokens: 100_000, model: REPLAY_MODEL, price: { ...PRICE, inputPerM: 5 }, window, requests: [{ ts: T0, window }] };
}

describe('prefixCost', () => {
  const rows: { window: Window; away: number; cost: number }[] = [
    { window: '1h', away: 0, cost: 0.05 },
    { window: '1h', away: 59, cost: 0.05 },
    { window: '1h', away: 60, cost: 0.05 },
    { window: '1h', away: 61, cost: 1 },
    { window: '1h', away: 120, cost: 1 },
    { window: '5m', away: 5, cost: 0.05 },
    { window: '5m', away: 6, cost: 0.625 },
  ];

  it.each(rows)('costs $cost after $away minutes on the $window window', ({ window, away, cost }) => {
    expect(prefixCost(how(window), away).point).toBeCloseTo(cost, 9);
  });

  it('changes once between 0 and 120 minutes', () => {
    const costs = Array.from({ length: 121 }, (_, minute) => prefixCost(how('1h'), minute).point);

    expect(costs.flatMap((cost, minute) => (minute > 0 && cost !== costs[minute - 1] ? [minute] : []))).toEqual([61]);
  });
});

describe('maxAway', () => {
  const rows: { window: Window; minutes: number }[] = [
    { window: '1h', minutes: 120 },
    { window: '5m', minutes: 10 },
  ];

  it.each(rows)('is $minutes minutes on the $window window', ({ window, minutes }) => {
    expect(maxAway(window)).toBe(minutes);
  });
});

describe('warmthAfter', () => {
  const rows: { window: Window; away: number; warmth: number }[] = [
    { window: '1h', away: 0, warmth: 1 },
    { window: '1h', away: 30, warmth: 0.5 },
    { window: '1h', away: 60, warmth: 0 },
    { window: '1h', away: 61, warmth: 0 },
    { window: '5m', away: 2.5, warmth: 0.5 },
  ];

  it.each(rows)('leaves $warmth of the $window window after $away minutes', ({ window, away, warmth }) => {
    expect(warmthAfter(window, away)).toBeCloseTo(warmth, 9);
  });
});

describe('heatColour', () => {
  // The theme's ramp runs from heat-0, cold, to heat-4, warm (themeColours.test.ts, warmthMeter.test.ts).
  const ends: { end: string; warmth: number; stop: RegExp }[] = [
    { end: 'warm', warmth: 1, stop: /--heat-4|#f6c443|rgb\(246[, ]+196[, ]+67\)/i },
    { end: 'cold', warmth: 0, stop: /--heat-0|#2b2a6b|rgb\(43[, ]+42[, ]+107\)/i },
  ];

  it.each(ends)("is the ramp's $end end at warmth $warmth", ({ warmth, stop }) => {
    expect(heatColour(warmth)).toMatch(stop);
  });

  it('moves through a different colour at each of five warmths', () => {
    expect(new Set([1, 0.7, 0.5, 0.3, 0].map((warmth) => heatColour(warmth))).size).toBe(5);
  });
});

// Prefixes 10,000, 50,000, 100,000, 200,000 and 300,000 over two sessions: the median, 100,000, is the
// second request of sess-1. A request of sess-2 falls between the first two of sess-1.
function fiveRequests(): ReplayResult {
  const first = session([
    req('msg_1', T0, { write1h: 50_000 }),
    req('msg_2', T0 + 10 * MIN, { read: 50_000, write1h: 50_000 }),
    req('msg_3', T0 + 20 * MIN, { read: 100_000, write1h: 100_000 }),
  ]);
  const second = session([req('msg_4', T0 + 5 * MIN, { write1h: 10_000 }), req('msg_5', T0 + 15 * MIN, { read: 10_000, write1h: 290_000 })], [], 'sess-2');
  return replayHistory([first, second], PRICES);
}

describe('the median request', () => {
  it('is the request the Replay curves use', () => {
    const result = fiveRequests();

    expect({
      screen: { tokens: result.howItWorks?.tokens, model: result.howItWorks?.model },
      curves: { tokens: result.charts.median?.tokens, model: result.charts.median?.model },
    }).toEqual({ screen: { tokens: 100_000, model: REPLAY_MODEL }, curves: { tokens: 100_000, model: REPLAY_MODEL } });
  });

  it('carries its own timeline up to itself, in time order', () => {
    expect(fiveRequests().howItWorks?.requests.map((r) => r.ts)).toEqual([T0, T0 + 10 * MIN]);
  });

  const windows: { window: Window; usage: { write5m?: number; write1h?: number } }[] = [
    { window: '5m', usage: { write5m: 100_000 } },
    { window: '1h', usage: { write1h: 100_000 } },
  ];

  it.each(windows)('has the $window window when it wrote for $window', ({ window, usage }) => {
    const result = replayHistory([session([req('msg_1', T0, usage)])], PRICES);

    expect(result.howItWorks?.window).toBe(window);
  });

  it('is absent when no request is priced', () => {
    const result = replayHistory([session([assistant({ id: 'msg_1', at: T0, usage: { write1h: 100_000 } })])], PRICES);

    expect(result.howItWorks).toBeNull();
  });
});

describe('EXAMPLE', () => {
  it('is a 100,000-token prefix on the 1-hour window at $5, reads x0.1 and writes x2', () => {
    expect(EXAMPLE).toMatchObject({ tokens: 100_000, window: '1h', price: { inputPerM: 5, readMult: 0.1, write1hMult: 2 } });
  });

  it('carries a row of requests in time order', () => {
    const times = EXAMPLE.requests.map((r) => r.ts);

    expect({ row: times.length > 1, times }).toEqual({ row: true, times: [...times].sort((a, b) => a - b) });
  });
});

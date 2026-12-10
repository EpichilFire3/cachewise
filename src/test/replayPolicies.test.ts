import { describe, expect, it } from 'vitest';
import { replayHistory, type PolicyId } from '../core/replay';
import type { SessionView } from '../core/sessions';
import { compaction, HOUR, SEC, T0 } from './jsonl';
import { MIN, policy, PRICES, req, session } from './replayFixtures';

// Spec Behaviour 13, 14, 15. PRICE: input 1 and output 5 per million tokens, write 5m x1.25,
// write 1h x2, read x0.1, so a token count over a million is its dollar figure.

// AC1: prefixes 100,000 then 110,000, request gap 10 minutes.
const growing = (): SessionView =>
  session([req('msg_1', T0, { write1h: 100_000 }), req('msg_2', T0 + 10 * MIN, { read: 100_000, write1h: 10_000 })]);

describe('replayHistory policies', () => {
  it('offers actual, all 5-minute, all 1-hour, fixed pings and smart keep-warm as the policies', () => {
    const result = replayHistory([growing()], PRICES);

    expect(result.policies.map((p) => p.id).sort()).toEqual(['actual', 'all1h', 'all5m', 'fixedPings', 'smartKeepWarm']);
  });

  it('gives every policy a total of zero for an empty history', () => {
    const result = replayHistory([], PRICES);

    expect(Object.fromEntries(result.policies.map((p) => [p.id, p.total.point]))).toEqual({
      actual: 0,
      all5m: 0,
      all1h: 0,
      fixedPings: 0,
      smartKeepWarm: 0,
    });
  });

  // Prompt tokens: (1,000 + 100,000) + (100,000 + 10,000) = 211,000 at 1 per million = 0.211.
  // Actual: 1,000 + 100,000 x 2 + 100,000 x 0.1 + 10,000 x 1.25 = 223,500 -> 0.2235.
  const mixed = (): SessionView =>
    session([req('msg_1', T0, { input: 1_000, write1h: 100_000 }), req('msg_2', T0 + 1 * MIN, { read: 100_000, write5m: 10_000 })]);

  it('prices no caching as every prompt token at the base input price', () => {
    const result = replayHistory([mixed()], PRICES);

    expect(result.noCaching.total.point).toBeCloseTo(0.211, 9);
  });

  it('ends the cumulative series at the actual and no-caching totals', () => {
    const result = replayHistory([mixed()], PRICES);

    const last = result.cumulative[result.cumulative.length - 1];
    expect({ actual: last?.costs.actual, noCaching: last?.costs.noCaching }).toEqual({
      actual: expect.closeTo(0.2235, 9),
      noCaching: expect.closeTo(0.211, 9),
    });
  });

  it('orders the cumulative series by time', () => {
    const later = session([req('msg_9', T0 + 3 * HOUR, { input: 1_000 })], [], 'sess-2');
    const result = replayHistory([later, mixed()], PRICES);

    const ts = result.cumulative.map((p) => p.ts);
    expect(ts).toEqual([...ts].sort((a, b) => a - b));
  });
});

describe('replayHistory actual', () => {
  // Spec Behaviour 10 and 14; technical constraint: actual equals the cost summed from logged tokens.
  const actualRows: { name: string; view: () => SessionView; point: number }[] = [
    {
      // msg_1 (repeated, one request): 1,000 + 100,000 x 2 + 2,000 x 5 = 211,000
      // msg_2: 500 + 50,000 x 0.1 + 20,000 x 1.25 + 1,000 x 5 = 35,500
      // msg_3 (after a compaction, unsplit writes, no earlier writer on its timeline: 1 hour): 40,000 x 2 = 80,000
      // msg_a (subagent run): 2,000 + 10,000 x 1.25 + 100 x 5 = 15,000
      // total 341,500 -> 0.3415
      name: 'two segments, a repeated message id, unsplit writes and a subagent run',
      view: () =>
        session(
          [
            req('msg_1', T0, { input: 1_000, write1h: 100_000, output: 2_000 }),
            req('msg_1', T0, { input: 1_000, write1h: 100_000, output: 2_000 }),
            req('msg_2', T0 + 2 * HOUR, { input: 500, read: 50_000, write5m: 20_000, output: 1_000 }),
            compaction(T0 + 2 * HOUR + 30 * SEC),
            req('msg_3', T0 + 2 * HOUR + 1 * MIN, { unsplit: 40_000 }),
          ],
          [[req('msg_a', T0 + 1 * MIN, { input: 2_000, write5m: 10_000, output: 100 })]],
        ),
      point: 0.3415,
    },
    {
      // 100,000 x 2 + 100,000 x 0.1 + 10,000 x 2 = 230,000 -> 0.23
      name: 'one timeline that grew its prefix',
      view: growing,
      point: 0.23,
    },
  ];

  it.each(actualRows)('prices actual as the sum of the logged request costs: $name', ({ view, point }) => {
    const result = replayHistory([view()], PRICES);

    expect(policy(result, 'actual').total.point).toBeCloseTo(point, 9);
  });
});

describe('replayHistory all 5-minute and all 1-hour', () => {
  // AC1. all5m: cold 100,000 x 1.25, then the 10-minute gap is cold: 110,000 x 1.25 -> 0.2625.
  // all1h: cold 100,000 x 2, then warm: 100,000 x 0.1 read + 10,000 x 2 written -> 0.23.
  const acRows: { id: PolicyId; point: number }[] = [
    { id: 'all5m', point: 0.2625 },
    { id: 'all1h', point: 0.23 },
  ];

  it.each(acRows)('prices the second request of the 100,000 to 110,000 timeline under $id at $point', ({ id, point }) => {
    const result = replayHistory([growing()], PRICES);

    expect(policy(result, id).total.point).toBeCloseTo(point, 9);
  });

  // Token totals over both requests: all5m writes 100,000 + 110,000; all1h writes 100,000 + 10,000 and reads 100,000.
  const tokenRows: { id: PolicyId; read: number; write: number }[] = [
    { id: 'all5m', read: 0, write: 210_000 },
    { id: 'all1h', read: 100_000, write: 110_000 },
  ];

  it.each(tokenRows)('replays the 100,000 to 110,000 timeline under $id as $read read and $write written', ({ id, read, write }) => {
    const result = replayHistory([growing()], PRICES);

    const tokens = policy(result, id).inputs.tokens;
    expect({ read: tokens.read, write: tokens.write5m + tokens.write1h + tokens.writeUnsplit }).toEqual({ read, write });
  });

  // Behaviour 15: warm when the request gap is at most the window; the first request on a timeline
  // is cold; a warm request reads the smaller prefix; writes at the policy multiplier; input and
  // output unchanged. First request writes 100,000 (cold: 0.125 under all5m, 0.2 under all1h).
  const windowRows: { name: string; id: PolicyId; view: () => SessionView; point: number }[] = [
    {
      name: 'a gap of exactly 5 minutes is warm',
      id: 'all5m',
      view: () => session([req('msg_1', T0, { write1h: 100_000 }), req('msg_2', T0 + 5 * MIN, { read: 100_000 })]),
      point: 0.135,
    },
    {
      name: 'a gap of 5 minutes and 1 second is cold',
      id: 'all5m',
      view: () => session([req('msg_1', T0, { write1h: 100_000 }), req('msg_2', T0 + 5 * MIN + SEC, { read: 100_000 })]),
      point: 0.25,
    },
    {
      name: 'a gap of exactly 60 minutes is warm',
      id: 'all1h',
      view: () => session([req('msg_1', T0, { write1h: 100_000 }), req('msg_2', T0 + 60 * MIN, { read: 100_000 })]),
      point: 0.21,
    },
    {
      name: 'a gap of 60 minutes and 1 second is cold',
      id: 'all1h',
      view: () => session([req('msg_1', T0, { write1h: 100_000 }), req('msg_2', T0 + 60 * MIN + SEC, { read: 100_000 })]),
      point: 0.4,
    },
    {
      // warm: reads its own 80,000 prefix, the smaller one: 0.125 + 0.008
      name: 'a warm request with a smaller prefix reads only its own prefix',
      id: 'all5m',
      view: () => session([req('msg_1', T0, { write1h: 100_000 }), req('msg_2', T0 + 1 * MIN, { read: 80_000 })]),
      point: 0.133,
    },
    {
      name: 'the first request after a compaction is cold',
      id: 'all1h',
      view: () => session([req('msg_1', T0, { write1h: 100_000 }), compaction(T0 + 30 * SEC), req('msg_2', T0 + 1 * MIN, { read: 100_000 })]),
      point: 0.4,
    },
    {
      name: 'the first request of a subagent run is cold',
      id: 'all1h',
      view: () => session([req('msg_1', T0, { write1h: 100_000 })], [[req('msg_a', T0 + 1 * MIN, { read: 100_000 })]]),
      point: 0.4,
    },
    {
      // 1,000 input + 50,000 x 1.25 + 2,000 x 5 = 73,500
      name: 'uncached input and output are kept and writes take the policy multiplier',
      id: 'all5m',
      view: () => session([req('msg_1', T0, { input: 1_000, write1h: 50_000, output: 2_000 })]),
      point: 0.0735,
    },
  ];

  it.each(windowRows)('re-prices a timeline under $id: $name', ({ id, view, point }) => {
    const result = replayHistory([view()], PRICES);

    expect(policy(result, id).total.point).toBeCloseTo(point, 9);
  });

  // AC3. Gaps 30 and 29 minutes, writes all 1-hour, prefixes 100,000, 105,000, 105,000:
  // 200,600 + 20,500 + 11,000 = 232,100 -> 0.2321 under both.
  it('prices all 1-hour equal to actual when every gap is under an hour and every write is 1-hour', () => {
    const view = session([
      req('msg_1', T0, { input: 100, write1h: 100_000, output: 100 }),
      req('msg_2', T0 + 30 * MIN, { read: 100_000, write1h: 5_000, output: 100 }),
      req('msg_3', T0 + 59 * MIN, { read: 105_000, output: 100 }),
    ]);

    const result = replayHistory([view], PRICES);

    expect({ actual: policy(result, 'actual').total.point, all1h: policy(result, 'all1h').total.point }).toEqual({
      actual: expect.closeTo(0.2321, 9),
      all1h: expect.closeTo(0.2321, 9),
    });
  });
});

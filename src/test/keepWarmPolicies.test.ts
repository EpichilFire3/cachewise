import { describe, expect, it } from 'vitest';
import { replayHistory } from '../core/replay';
import type { SessionView } from '../core/sessions';
import { compaction, humanPrompt, HOUR, SEC, T0 } from './jsonl';
import { awayLines, awaySession, MIN, policy, PREFIX, PRICES, req, session, times, workingSession } from './replayFixtures';

// Spec Behaviour 16 and 17, Failure 45. PRICE: input 1 and output 5 per million, write 5m x1.25,
// read x0.1. Prefix 100,000: cold write 0.125, warm read 0.01, ping 0.01 + 10 x 5 / 1e6 = 0.01005,
// penalty (1.25 - 0.1) x 100,000 / 1e6 = 0.115.

function twoRequests(gapMs: number): SessionView {
  return session([req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + gapMs, { read: PREFIX })]);
}

describe('replayHistory fixed 4.5-minute pings', () => {
  // Pings at 4.5, 9, 13.5 ... minutes after the last request, only in gaps longer than 5 minutes.
  const pingRows: { name: string; gapMs: number; pings: number }[] = [
    { name: 'exactly 5 minutes', gapMs: 5 * MIN, pings: 0 },
    { name: '5 minutes and 1 second', gapMs: 5 * MIN + SEC, pings: 1 },
    { name: '12 minutes', gapMs: 12 * MIN, pings: 2 },
    { name: '2 hours, uncapped', gapMs: 2 * HOUR, pings: 26 },
  ];

  it.each(pingRows)('sends $pings fixed pings in a request gap of $name', ({ gapMs, pings }) => {
    const result = replayHistory([twoRequests(gapMs)], PRICES);

    expect(policy(result, 'fixedPings').pings).toBe(pings);
  });

  // AC4: cold write 0.125 + 2 pings x 0.01005 + warm read 0.01 = 0.1551.
  it('prices a 12-minute gap as 2 pings of a prefix read plus 10 output tokens and a warm next request', () => {
    const result = replayHistory([twoRequests(12 * MIN)], PRICES);

    expect(policy(result, 'fixedPings').total.point).toBeCloseTo(0.1551, 9);
  });

  it('sends no fixed ping after a timeline last request when the session goes on in a new segment', () => {
    const view = session([req('msg_1', T0, { write1h: PREFIX }), compaction(T0 + SEC), req('msg_2', T0 + 30 * MIN, { write1h: PREFIX })]);

    const result = replayHistory([view], PRICES);

    expect(policy(result, 'fixedPings').pings).toBe(0);
  });
});

describe('replayHistory smart keep-warm', () => {
  // AC5, Failure 45: the 8-minute gap has ping times at 4.5 minutes only. With every earlier gap of
  // its kind 7 minutes long, P at t = 4.5 is 1, so P x penalty 0.115 > ping cost 0.01005: it pings
  // once when its history has 30 entries and never with 29. The earlier gaps have fewer than 30.
  const floorRows: { kind: string; count: number; view: () => SessionView; pings: number }[] = [
    { kind: 'non-busy away', count: 29, view: () => awaySession([...times(29, 7 * MIN), 8 * MIN]), pings: 0 },
    { kind: 'non-busy away', count: 30, view: () => awaySession([...times(30, 7 * MIN), 8 * MIN]), pings: 1 },
    { kind: 'working', count: 29, view: () => workingSession([...times(29, 7 * MIN), 8 * MIN]), pings: 0 },
    { kind: 'working', count: 30, view: () => workingSession([...times(30, 7 * MIN), 8 * MIN]), pings: 1 },
  ];

  it.each(floorRows)('sends $pings smart pings in an 8-minute $kind gap after $count earlier gaps of 7 minutes', ({ view, pings }) => {
    const result = replayHistory([view()], PRICES);

    expect(policy(result, 'smartKeepWarm').pings).toBe(pings);
  });

  // AC6. History: 24 away gaps of 7 minutes, 3 of 25 minutes, 3 of 10 hours. In the new 30-minute
  // away gap: t = 4.5 -> P = 24/30, ping; t = 9 -> no gap of the 6 still open ends by 14, P = 0, stop.
  // Had it gone on, t = 22.5 -> P = 3/6 would ping again, giving 2.
  const stopping = (): SessionView => awaySession([...times(24, 7 * MIN), ...times(3, 25 * MIN), ...times(3, 10 * HOUR), 30 * MIN]);

  it('pings once in a new non-busy away gap and stops when P x penalty falls below the ping cost', () => {
    const result = replayHistory([stopping()], PRICES);

    expect(policy(result, 'smartKeepWarm').pings).toBe(1);
  });

  // 32 requests, every one cold on the 5-minute window (the pinged gap expires at 9.5 minutes, its
  // next request comes at 30): 32 x 0.125 + 1 ping x 0.01005 = 4.01005.
  it('prices the request after the stopped pings cold', () => {
    const result = replayHistory([stopping()], PRICES);

    expect(policy(result, 'smartKeepWarm').total.point).toBeCloseTo(4.01005, 9);
  });

  // Behaviour 17 wakeups. History: 30 away gaps of 10 minutes. New away gap: reply at A, a wakeup at
  // A + 2 minutes, the human prompt at A + 10 minutes. The second request gap pings from the wakeup at
  // A + 6.5 minutes with t = 6.5: P = 1, ping. Measured from the wakeup (t = 4.5) P would be 0.
  it('measures t from the start of the away gap after a wakeup', () => {
    const { lines, last } = awayLines(times(30, 10 * MIN));
    const view = session([
      ...lines,
      req('msg_wake', last + 2 * MIN, { read: PREFIX }, 'end_turn'),
      humanPrompt(last + 10 * MIN),
      req('msg_end', last + 10 * MIN + SEC, { read: PREFIX }, 'end_turn'),
    ]);

    const result = replayHistory([view], PRICES);

    expect(policy(result, 'smartKeepWarm').pings).toBe(1);
  });

  // AC7. 30 earlier away gaps of 10 hours give P = 0 at t = 4.5 in the 8-minute gap. The 30 later
  // gaps of 4.75 minutes would raise P to about 1/2 if counted; they are too short for a ping time.
  it('takes P only from away gaps that ended before the gap started', () => {
    const view = awaySession([...times(30, 10 * HOUR), 8 * MIN, ...times(30, 285 * SEC)]);

    const result = replayHistory([view], PRICES);

    expect(policy(result, 'smartKeepWarm').pings).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import { buildNotice, wakeCostsOf } from '../core/live';
import { humanPrompt, T0 } from './jsonl';
import { liveReq, liveSession, WAKE_1H, WAKE_5M } from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec Behaviour 25: C = the last request's uncached input + reads + writes; now = C x base x read
// multiplier; after expiry = C x base x the window's write multiplier; penalty = after - now.
// Output is left out. Price: $3 per million, read x0.1, 5m write x1.25, 1h write x2, verified, so
// low = high = point. C = 100,000: now 0.03; 1h cold 0.60, penalty 0.57; 5m cold 0.375, penalty 0.345.

function money(value: number) {
  return { point: expect.closeTo(value, 9), low: expect.closeTo(value, 9), high: expect.closeTo(value, 9) };
}

describe('wakeCostsOf', () => {
  const rows: { name: string; lines: string[]; now: number; cold: number; penalty: number }[] = [
    { name: 'a 1-hour write of input total 100,000', lines: [liveReq('msg_1', T0, WAKE_1H)], now: 0.03, cold: 0.6, penalty: 0.57 },
    { name: 'a 5-minute write of input total 100,000', lines: [liveReq('msg_1', T0, WAKE_5M)], now: 0.03, cold: 0.375, penalty: 0.345 },
    {
      // Requirement 9: the last request wrote nothing, so it takes the 5-minute window of the earlier writer.
      name: 'a last request that wrote nothing after a 5-minute writer',
      lines: [liveReq('msg_0', T0 - MIN, { write5m: 50_000 }), liveReq('msg_1', T0, { read: 100_000, output: 2_000 })],
      now: 0.03,
      cold: 0.375,
      penalty: 0.345,
    },
    {
      // Requirement 9: no writer on the timeline, so 1 hour.
      name: 'a last request that wrote nothing with no earlier writer',
      lines: [liveReq('msg_1', T0, { input: 10_000, read: 90_000, output: 2_000 })],
      now: 0.03,
      cold: 0.6,
      penalty: 0.57,
    },
  ];

  it.each(rows)('prices the wake of $name', ({ lines, now, cold, penalty }) => {
    const view = liveSession([humanPrompt(T0 - 2 * MIN), ...lines]);

    const wake = wakeCostsOf(view);

    expect({ tokens: wake?.tokens, now: wake?.now, cold: wake?.cold, penalty: wake?.penalty }).toEqual({
      tokens: 100_000,
      now: money(now),
      cold: money(cold),
      penalty: money(penalty),
    });
  });

  it('gives no wake costs when the last request model has no price', () => {
    const view = liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, WAKE_1H, 'end_turn', 'model-without-price')]);

    expect(wakeCostsOf(view)).toBeNull();
  });
});

describe('buildNotice', () => {
  // Behaviour 31: the project, the time left before cold (expiry 1 hour after the 1-hour write) and the wake costs.
  it('builds the notice from the project, the expiry and the wake costs of the session', () => {
    const view = liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);

    const notice = buildNotice(view, T0 + 10 * MIN);

    expect({
      sessionId: notice?.sessionId,
      project: notice?.project,
      at: notice?.at,
      expiresAt: notice?.expiresAt,
      wakeNow: notice?.wake?.now.point,
      wakeCold: notice?.wake?.cold.point,
    }).toEqual({
      sessionId: 'sess-1',
      project: 'proj-a',
      at: T0 + 10 * MIN,
      expiresAt: T0 + 60 * MIN,
      wakeNow: expect.closeTo(0.03, 9),
      wakeCold: expect.closeTo(0.6, 9),
    });
  });
});

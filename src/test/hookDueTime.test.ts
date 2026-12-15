import { describe, expect, it } from 'vitest';
import { awayGapRequests, dueTime } from '../core/hook';
import { humanPrompt, SEC } from './jsonl';
import { liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec Behaviour 2 and 3: a request's candidate is its time plus its window minus the smaller of M and
// half the window; the due time is the first candidate with no later request of the gap at or before it.
// Requests of subagent runs do not count.

/** The agent stops at 12:00. */
const STOP = Date.parse('2026-12-05T12:00:00.000Z');

type Requests = Parameters<typeof dueTime>[0];

describe('dueTime', () => {
  const rows: { due: string; given: string; minutes: number; requests: Requests; expected: number }[] = [
    { due: '12:50', given: 'M = 10 and no wakeup', minutes: 10, requests: [{ ts: STOP, window: '1h' }], expected: STOP + 50 * MIN },
    {
      due: '13:20',
      given: 'M = 10 and a wakeup at 12:30',
      minutes: 10,
      requests: [
        { ts: STOP, window: '1h' },
        { ts: STOP + 30 * MIN, window: '1h' },
      ],
      expected: STOP + 80 * MIN,
    },
    {
      due: '14:00',
      given: 'M = 10 and wakeups at 12:30 and 13:10',
      minutes: 10,
      requests: [
        { ts: STOP, window: '1h' },
        { ts: STOP + 30 * MIN, window: '1h' },
        { ts: STOP + 70 * MIN, window: '1h' },
      ],
      expected: STOP + 120 * MIN,
    },
    {
      due: '13:40',
      given: 'M = 10 and a wakeup exactly at 12:50',
      minutes: 10,
      requests: [
        { ts: STOP, window: '1h' },
        { ts: STOP + 50 * MIN, window: '1h' },
      ],
      expected: STOP + 100 * MIN,
    },
    {
      due: '12:50',
      given: 'M = 10 and a wakeup at 12:55, after the candidate',
      minutes: 10,
      requests: [
        { ts: STOP, window: '1h' },
        { ts: STOP + 55 * MIN, window: '1h' },
      ],
      expected: STOP + 50 * MIN,
    },
    { due: '12:59', given: 'M = 1', minutes: 1, requests: [{ ts: STOP, window: '1h' }], expected: STOP + 59 * MIN },
    { due: '12:30', given: 'M = 30, half the window', minutes: 30, requests: [{ ts: STOP, window: '1h' }], expected: STOP + 30 * MIN },
    { due: '12:02:30', given: 'M = 10 on the 5-minute window', minutes: 10, requests: [{ ts: STOP, window: '5m' }], expected: STOP + 150 * SEC },
    { due: '12:02:30', given: 'M = 3 on the 5-minute window', minutes: 3, requests: [{ ts: STOP, window: '5m' }], expected: STOP + 150 * SEC },
    { due: '12:03', given: 'M = 2 on the 5-minute window', minutes: 2, requests: [{ ts: STOP, window: '5m' }], expected: STOP + 3 * MIN },
    {
      due: '12:32:30',
      given: 'M = 10 and a wakeup at 12:30 on the 5-minute window',
      minutes: 10,
      requests: [
        { ts: STOP, window: '1h' },
        { ts: STOP + 30 * MIN, window: '5m' },
      ],
      expected: STOP + 32 * MIN + 30 * SEC,
    },
  ];

  it.each(rows)('is due at $due given $given', ({ minutes, requests, expected }) => {
    expect(dueTime(requests, minutes)).toBe(expected);
  });
});

describe('awayGapRequests', () => {
  it("holds the gap's own requests from the end of turn on, without those of a subagent run or after the return", () => {
    const view = liveSession(
      [
        humanPrompt(STOP - 5 * SEC),
        liveReq('msg_end', STOP, WAKE_1H, 'end_turn'),
        liveReq('msg_wake', STOP + 30 * MIN, WAKE_1H, 'end_turn'),
        humanPrompt(STOP + 90 * MIN),
        liveReq('msg_reply', STOP + 90 * MIN + SEC, WAKE_1H, 'tool_use'),
      ],
      'sess-1',
      [[liveReq('msg_run', STOP + 40 * MIN, WAKE_1H, 'end_turn')]],
    );

    expect(awayGapRequests(view).map((gap) => gap.map((r) => r.ts))).toEqual([[STOP, STOP + 30 * MIN]]);
  });
});

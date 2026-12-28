import { afterEach, describe, expect, it } from 'vitest';
import { breaksOf, lengthBins } from '../core/breaks';
import type { SessionView } from '../core/sessions';
import type { ReplayResponse } from '../server/app';
import { assistant, compaction, getJson, HOUR, humanPrompt, jsonl, loadFixture, removeTempDirs, SEC, T0, taskNotification, toolResult, toolUse } from './jsonl';
import { MIN, REPLAY_MODEL, req, session } from './replayFixtures';
import { SWITCHED_MODEL } from './rewriteTotalsFixtures';
import { brk } from './timeAxisRig';
import { customTitle } from './titles';

// Spec e4-replay-and-session-pages Behaviour 16 and Failure 46: a cold return is a break "whose next request in that
// session is a rewrite caused by expiry". A break runs from the reply that ended
// a turn to the next typed prompt. A request rewrites what the one before it cached and it did not read, at most what
// it wrote; more than the window after the request before it, the cause is expiry.

afterEach(removeTempDirs);

const CACHED = 40_000;

const start = (): string => req('msg_1', T0, { write5m: CACHED }, 'end_turn');

const returnsOf = (view: SessionView) => breaksOf([view]).map(({ durationMs, isColdReturn, tokens }) => ({ minutes: durationMs / MIN, isColdReturn, tokens }));

describe('a break', () => {
  const cold: { what: string; lines: string[]; minutes: number; tokens: number }[] = [
    {
      what: 'when the next request writes again 30,000 tokens that timed out',
      lines: [start(), humanPrompt(T0 + 7 * MIN), req('msg_2', T0 + 7 * MIN + SEC, { read: 10_000, write5m: 30_000 })],
      minutes: 7,
      tokens: 30_000,
    },
    {
      what: 'when the next request comes at the very end of the break',
      lines: [start(), humanPrompt(T0 + 7 * MIN), req('msg_2', T0 + 7 * MIN, { write5m: CACHED })],
      minutes: 7,
      tokens: CACHED,
    },
    {
      what: 'when a wakeup kept the cache warm only part of the way',
      lines: [
        start(),
        taskNotification(T0 + 4 * MIN - SEC, 'toolu_x'),
        req('msg_2', T0 + 4 * MIN, { read: CACHED }, 'end_turn'),
        humanPrompt(T0 + 20 * MIN),
        req('msg_3', T0 + 20 * MIN + SEC, { write5m: CACHED }),
      ],
      minutes: 20,
      tokens: CACHED,
    },
    {
      what: 'when it outlasted the 1-hour window it was written on',
      lines: [req('msg_1', T0, { write1h: CACHED }, 'end_turn'), humanPrompt(T0 + 61 * MIN), req('msg_2', T0 + 61 * MIN + SEC, { write1h: CACHED })],
      minutes: 61,
      tokens: CACHED,
    },
  ];

  it.each(cold)('is a cold return $what', ({ lines, minutes, tokens }) => {
    expect(returnsOf(session(lines))).toEqual([{ minutes, isColdReturn: true, tokens }]);
  });

  const warm: { what: string; lines: string[]; minutes: number }[] = [
    {
      what: 'when the conversation was compacted before the next request',
      lines: [start(), humanPrompt(T0 + 7 * MIN), compaction(T0 + 7 * MIN + SEC), req('msg_2', T0 + 7 * MIN + 10 * SEC, { write5m: CACHED })],
      minutes: 7,
    },
    {
      what: 'when the model changed inside the window',
      lines: [start(), humanPrompt(T0 + 2 * MIN), assistant({ id: 'msg_2', at: T0 + 2 * MIN + SEC, model: SWITCHED_MODEL, usage: { write5m: CACHED } })],
      minutes: 2,
    },
    { what: 'when no request came after it', lines: [start(), humanPrompt(T0 + 7 * MIN)], minutes: 7 },
    {
      what: 'of 30 minutes on the 1-hour window',
      lines: [req('msg_1', T0, { write1h: CACHED }, 'end_turn'), humanPrompt(T0 + 30 * MIN), req('msg_2', T0 + 30 * MIN + SEC, { read: CACHED })],
      minutes: 30,
    },
    {
      what: 'when only the second request after it went cold',
      lines: [
        start(),
        humanPrompt(T0 + 2 * MIN),
        req('msg_2', T0 + 3 * MIN, { read: CACHED }),
        toolResult(T0 + 9 * MIN - SEC, 'toolu_1'),
        req('msg_3', T0 + 9 * MIN, { write5m: CACHED }),
      ],
      minutes: 2,
    },
    {
      what: 'when a wakeup inside it went cold and the next request did not',
      lines: [
        start(),
        taskNotification(T0 + 6 * MIN - SEC, 'toolu_x'),
        req('msg_2', T0 + 6 * MIN, { write5m: CACHED }, 'end_turn'),
        humanPrompt(T0 + 8 * MIN),
        req('msg_3', T0 + 8 * MIN + SEC, { read: CACHED }),
      ],
      minutes: 8,
    },
  ];

  it.each(warm)('is not a cold return $what', ({ lines, minutes }) => {
    expect(returnsOf(session(lines))).toEqual([{ minutes, isColdReturn: false, tokens: 0 }]);
  });

  // The background task has no notification, so it still runs at the end of the log and the break is busy.
  it('is busy and a cold return when a task ran through it and the cache timed out', () => {
    const view = session([
      assistant({
        id: 'msg_bg',
        at: T0 - 10 * SEC,
        model: REPLAY_MODEL,
        usage: { write5m: CACHED },
        content: [toolUse('toolu_bg', 'Bash', { command: 'make', run_in_background: true })],
      }),
      toolResult(T0 - 9 * SEC, 'toolu_bg'),
      req('msg_1', T0, { read: CACHED, write5m: 1_000 }, 'end_turn'),
      humanPrompt(T0 + 10 * MIN),
      req('msg_2', T0 + 10 * MIN + SEC, { write5m: 41_000 }),
    ]);

    expect(breaksOf([view]).map(({ busy, isColdReturn, tokens }) => ({ busy, isColdReturn, tokens }))).toEqual([{ busy: true, isColdReturn: true, tokens: 41_000 }]);
  });
});

describe('the breaks of a history', () => {
  it('gives every closed break of every session and no open away gap', () => {
    const two = session([start(), humanPrompt(T0 + 2 * MIN), req('msg_2', T0 + 2 * MIN + SEC, { read: CACHED }, 'end_turn'), humanPrompt(T0 + 5 * MIN + SEC)]);
    const oneThenOpen = session([start(), humanPrompt(T0 + 4 * MIN), req('msg_2', T0 + 4 * MIN + SEC, { read: CACHED }, 'end_turn')], [], 'sess-2');

    const minutes = breaksOf([two, oneThenOpen]).map((b) => b.durationMs / MIN);

    expect(minutes.sort((a, b) => a - b)).toEqual([2, 3, 4]);
  });

  it('gives no break for no session', () => {
    expect(breaksOf([])).toEqual([]);
  });
});

// Spec Behaviour 59: "one histogram of break lengths on the existing time axis, with each bar split Warm and Cold and
// marks at 5 minutes and 1 hour". A bar holds the breaks longer than its first length and at most its last.
describe('lengthBins', () => {
  const second = 1 / 60;
  const last = (toMin: number | null): number => toMin ?? Infinity;

  it.each([{ minutes: 2 }, { minutes: 5 }, { minutes: 5 + second }, { minutes: 60 }, { minutes: 60 + second }, { minutes: 600 }])('puts a break of $minutes minutes in the one bar of its length', ({ minutes }) => {
    const holding = lengthBins([brk(minutes)]).filter((bin) => bin.warm + bin.cold > 0);

    expect(holding.map((bin) => ({ inside: bin.fromMin < minutes && minutes <= last(bin.toMin), warm: bin.warm, cold: bin.cold }))).toEqual([{ inside: true, warm: 1, cold: 0 }]);
  });

  it('splits a bar into warm and cold returns, busy ones included', () => {
    const cold = { isColdReturn: true, tokens: 5_000 };
    const holding = lengthBins([brk(10), brk(10, { busy: true }), brk(10, cold), brk(10, { busy: true, ...cold }), brk(10, cold)]).filter((bin) => bin.warm + bin.cold > 0);

    expect(holding.map(({ warm, cold: colds }) => ({ warm, cold: colds }))).toEqual([{ warm: 2, cold: 3 }]);
  });

  it.each([{ mark: 5 }, { mark: 60 }])('has no bar on both sides of the mark at $mark minutes', ({ mark }) => {
    const bins = lengthBins([brk(2), brk(30), brk(90)]);

    expect({ bins: bins.length > 0, across: bins.filter((bin) => bin.fromMin < mark && last(bin.toMin) > mark) }).toEqual({ bins: true, across: [] });
  });

  it('counts nothing for no break', () => {
    expect(lengthBins([]).filter((bin) => bin.warm + bin.cold > 0)).toEqual([]);
  });
});

// Technical constraints: "The replay answer adds, per break: length, end, busy, cold return, tokens re-read and
// session name. Rules out: sending prompts or any other transcript text."
describe('GET /api/replay', () => {
  it('carries each break with its length, end, session name and tokens re-read', async () => {
    const loaded = await loadFixture({
      'proj-a/sess-1.jsonl': jsonl(
        customTitle('Cold study qx', 'sess-1'),
        assistant({ id: 'msg_1', at: T0, stop: 'end_turn', usage: { write5m: 38_355 } }),
        humanPrompt(T0 + HOUR),
        assistant({ id: 'msg_2', at: T0 + HOUR + MIN, usage: { write5m: 38_355 } }),
      ),
    });

    const body = await getJson<ReplayResponse>(loaded.app, '/api/replay');

    expect(body.replay.breaks).toEqual([{ durationMs: HOUR, end: T0 + HOUR, busy: false, isColdReturn: true, tokens: 38_355, session: 'Cold study qx' }]);
  });
});

import { describe, expect, it } from 'vitest';
import { replayHook, type HookReplay, type HookRow } from '../core/hook';
import { buildSession, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import { HOUR, humanPrompt, jsonl, SEC, toolResult, toolUse, assistant, type Usage } from './jsonl';
import { liveReq, liveSession, WAKE_1H, WAKE_5M } from './liveFixtures';
import { MIN, PRICE, REPLAY_MODEL, req, workingSession } from './replayFixtures';

// Spec Behaviour 6 to 9, Failure 38 and 39: the notify hook replayed over every away gap of the loaded
// history. The agent stops at 12:00 and the 1-hour cache goes cold at 13:00, so at M = 10 the notify is
// due at 12:50. Stakes: an input total of 100,000 tokens at $3 per million, times the write multiplier
// minus the read multiplier: 0.3 x (2 - 0.1) = 0.57 for 1 hour, 0.3 x (1.25 - 0.1) = 0.345 for 5 minutes.

const STOP = Date.parse('2026-12-05T12:00:00.000Z');
/** Long after every due time of these fixtures. */
const LATER = STOP + 100 * HOUR;

interface GapSpec {
  /** Wakeup requests, as offsets from the stop. */
  wakeups?: number[];
  /** The human prompt's offset from the stop; null: none by the end of the log. */
  prompt: number | null;
  usage?: Usage;
  model?: string;
  id?: string;
  subagents?: string[][];
}

/** One session with one away gap from STOP; every wakeup ends its turn again. */
function gapSession({ wakeups = [], prompt, usage = WAKE_1H, model = 'model-w', id = 'sess-1', subagents = [] }: GapSpec): SessionView {
  return liveSession(
    [
      humanPrompt(STOP - 5 * SEC),
      liveReq('msg_end', STOP, usage, 'end_turn', model),
      ...wakeups.map((at, i) => liveReq(`msg_wake_${i}`, STOP + at, usage, 'end_turn', model)),
      ...(prompt === null ? [] : [humanPrompt(STOP + prompt)]),
    ],
    id,
    subagents,
  );
}

function rowOf(hook: HookReplay, minutes: number): HookRow {
  const row = hook.rows.find((r) => r.minutes === minutes);
  if (row === undefined) throw new Error(`the hook replay has no row for M = ${minutes}`);
  return row;
}

function countsOf(row: HookRow) {
  return {
    notifies: row.notifies,
    nearMisses: row.nearMisses.count,
    ceiling: row.ceiling.count,
    backInTime: row.backInTime,
    neverResumed: row.neverResumed,
  };
}

const NONE = { notifies: 0, nearMisses: 0, ceiling: 0, backInTime: 0, neverResumed: 0 };
const BACK = { ...NONE, notifies: 1, backInTime: 1 };
const NEAR = { ...NONE, notifies: 1, nearMisses: 1, ceiling: 1 };
const LATE = { ...NONE, notifies: 1, ceiling: 1 };
const NEVER = { ...NONE, notifies: 1, neverResumed: 1 };

const money = (value: number) => ({ point: expect.closeTo(value, 9), low: expect.closeTo(value, 9), high: expect.closeTo(value, 9) });

describe('hook replay outcomes', () => {
  const rows: { outcome: string; given: string; gap: GapSpec; now: number; expected: typeof NONE }[] = [
    { outcome: 'a near miss', given: 'a prompt at 13:30', gap: { prompt: 90 * MIN }, now: LATER, expected: NEAR },
    { outcome: 'a later return', given: 'a prompt at 15:00', gap: { prompt: 180 * MIN }, now: LATER, expected: LATE },
    { outcome: 'a near miss', given: 'a wakeup at 13:20, after the cache went cold, and a prompt at 13:40', gap: { wakeups: [80 * MIN], prompt: 100 * MIN }, now: LATER, expected: NEAR },
    { outcome: 'back in time', given: 'a wakeup at 12:55 and a prompt at 13:40', gap: { wakeups: [55 * MIN], prompt: 100 * MIN }, now: LATER, expected: BACK },
    { outcome: 'back in time', given: 'wakeups at 12:55 and 13:40 and a prompt at 14:30', gap: { wakeups: [55 * MIN, 100 * MIN], prompt: 150 * MIN }, now: LATER, expected: BACK },
    { outcome: 'one near miss and one notify', given: 'a wakeup at 12:55 and a prompt at 14:30', gap: { wakeups: [55 * MIN], prompt: 150 * MIN }, now: LATER, expected: NEAR },
    { outcome: 'no notify', given: 'a prompt at 12:50, the due time', gap: { prompt: 50 * MIN }, now: LATER, expected: NONE },
    { outcome: 'back in time', given: 'a prompt 1 s after the due time', gap: { prompt: 50 * MIN + SEC }, now: LATER, expected: BACK },
    { outcome: 'back in time', given: 'a prompt at 13:00, expiry', gap: { prompt: 60 * MIN }, now: LATER, expected: BACK },
    { outcome: 'a near miss', given: 'a prompt 1 s after expiry', gap: { prompt: 60 * MIN + SEC }, now: LATER, expected: NEAR },
    { outcome: 'a near miss', given: 'a prompt at 14:00, one window after expiry', gap: { prompt: 120 * MIN }, now: LATER, expected: NEAR },
    { outcome: 'a later return', given: 'a prompt 1 s more than one window after expiry', gap: { prompt: 120 * MIN + SEC }, now: LATER, expected: LATE },
    { outcome: 'never resumed', given: 'no prompt and the due time past', gap: { prompt: null }, now: STOP + 50 * MIN + SEC, expected: NEVER },
    { outcome: 'nothing', given: 'no prompt and the due time 1 s away', gap: { prompt: null }, now: STOP + 50 * MIN - SEC, expected: NONE },
    { outcome: 'a later return', given: 'the 5-minute window and a prompt at 12:11', gap: { prompt: 11 * MIN, usage: WAKE_5M }, now: LATER, expected: LATE },
  ];

  it.each(rows)('counts $outcome given $given', ({ gap, now, expected }) => {
    const hook = replayHook([gapSession(gap)], 10, now);

    expect(countsOf(rowOf(hook, 10))).toEqual(expected);
  });

  // Counted as a wakeup, the run's request at 12:30 would move expiry to 13:30 and the prompt would be in time.
  it('does not let a subagent request move expiry', () => {
    const view = gapSession({ prompt: 90 * MIN, subagents: [[liveReq('msg_run', STOP + 30 * MIN, WAKE_1H, 'end_turn')]] });

    const hook = replayHook([view], 10, LATER);

    expect(countsOf(rowOf(hook, 10))).toEqual(NEAR);
  });
});

describe('hook replay rows', () => {
  const rows: { current: number; minutes: number[] }[] = [
    { current: 10, minutes: [1, 2, 5, 10, 15, 20, 30] },
    { current: 7, minutes: [1, 2, 5, 7, 10, 15, 20, 30] },
  ];

  it.each(rows)('holds one row per M and marks $current as the current one', ({ current, minutes }) => {
    const hook = replayHook([gapSession({ prompt: 90 * MIN })], current, LATER);

    expect({
      minutes: hook.rows.map((r) => r.minutes).sort((a, b) => a - b),
      current: hook.rows.filter((r) => r.current).map((r) => r.minutes),
    }).toEqual({ minutes, current: [current] });
  });

  // A prompt at 12:55 is at the due time of M = 5 and before those of 1 and 2; from M = 10 up the notify came first.
  it('gives each M its own notifies', () => {
    const hook = replayHook([gapSession({ prompt: 55 * MIN })], 10, LATER);

    expect(Object.fromEntries(hook.rows.map((r) => [r.minutes, r.notifies]))).toEqual({ 1: 0, 2: 0, 5: 0, 10: 1, 15: 1, 20: 1, 30: 1 });
  });
});

describe('hook replay stakes', () => {
  it('sums near misses apart from the ceiling, which adds later returns', () => {
    const near = gapSession({ prompt: 90 * MIN, id: 'sess-near' });
    const late = gapSession({ prompt: 180 * MIN, id: 'sess-late' });

    const row = rowOf(replayHook([near, late], 10, LATER), 10);

    expect({ nearMisses: row.nearMisses, ceiling: row.ceiling }).toEqual({
      nearMisses: { count: 1, money: money(0.57), tokens: 100_000, pricedTokens: 100_000 },
      ceiling: { count: 2, money: money(1.14), tokens: 200_000, pricedTokens: 200_000 },
    });
  });

  it('prices a near miss on the 5-minute window with the 5-minute write multiplier', () => {
    const row = rowOf(replayHook([gapSession({ prompt: 8 * MIN, usage: WAKE_5M })], 10, LATER), 10);

    expect(row.nearMisses).toEqual({ count: 1, money: money(0.345), tokens: 100_000, pricedTokens: 100_000 });
  });

  // The wakeup at 13:20 carries 200,000 input tokens: 0.6 x 1.9 = 1.14.
  it('takes the stake from the last request before the return', () => {
    const view = liveSession([
      humanPrompt(STOP - 5 * SEC),
      liveReq('msg_end', STOP, WAKE_1H, 'end_turn'),
      liveReq('msg_wake', STOP + 80 * MIN, { input: 1_000, read: 90_000, write1h: 109_000, output: 5_000 }, 'end_turn'),
      humanPrompt(STOP + 100 * MIN),
      liveReq('msg_reply', STOP + 100 * MIN + SEC, WAKE_1H, 'tool_use'),
    ]);

    const row = rowOf(replayHook([view], 10, LATER), 10);

    expect(row.nearMisses).toEqual({ count: 1, money: money(1.14), tokens: 200_000, pricedTokens: 200_000 });
  });

  // $1 per million, unverified: 0.1 x 1.9 = 0.19, from 0.8 x (0.152) to 1.25 x (0.2375).
  it('gives the range of an unverified price', () => {
    const text = jsonl(humanPrompt(STOP - 5 * SEC), req('msg_end', STOP, { write1h: 100_000 }, 'end_turn'), humanPrompt(STOP + 90 * MIN));
    const { view } = buildSession('sess-1', 'proj-a', parseTranscript(text), [], { [REPLAY_MODEL]: { ...PRICE, verified: false } });

    const row = rowOf(replayHook([view], 10, LATER), 10);

    expect(row.nearMisses.money).toEqual({ point: expect.closeTo(0.19, 9), low: expect.closeTo(0.152, 9), high: expect.closeTo(0.2375, 9) });
  });

  it('counts a gap with no price in counts and tokens only', () => {
    const priced = gapSession({ prompt: 90 * MIN, id: 'sess-priced' });
    const unpriced = gapSession({ prompt: 90 * MIN, id: 'sess-unpriced', model: 'model-with-no-price' });

    const hook = replayHook([priced, unpriced], 10, LATER);

    expect({ unpricedGaps: hook.unpricedGaps, nearMisses: rowOf(hook, 10).nearMisses }).toEqual({
      unpricedGaps: 1,
      nearMisses: { count: 2, money: money(0.57), tokens: 200_000, pricedTokens: 100_000 },
    });
  });
});

describe('hook replay history', () => {
  // One notify; the first and last requests of the history are 48 hours apart.
  it('gives half a notify a day for one notify in two days', () => {
    const last = liveSession([liveReq('msg_last', STOP + 48 * HOUR, WAKE_1H, 'tool_use')], 'sess-last');

    const hook = replayHook([gapSession({ prompt: 90 * MIN }), last], 10, LATER);

    expect(rowOf(hook, 10).perDay).toBeCloseTo(0.5, 9);
  });

  it('counts a history shorter than one day as one day', () => {
    const last = liveSession([liveReq('msg_last', STOP + 6 * HOUR, WAKE_1H, 'tool_use')], 'sess-last');

    const hook = replayHook([gapSession({ prompt: 90 * MIN }), last], 10, LATER);

    expect(rowOf(hook, 10).perDay).toBe(1);
  });

  // The background task has no notification, so it still runs at the end of the log and the gap is busy.
  it('counts a busy away gap', () => {
    const view = liveSession([
      humanPrompt(STOP - 20 * SEC),
      assistant({
        id: 'msg_bg',
        at: STOP - 10 * SEC,
        model: 'model-w',
        stop: 'tool_use',
        usage: WAKE_1H,
        content: [toolUse('toolu_bg', 'Bash', { command: 'make', run_in_background: true })],
      }),
      toolResult(STOP - 9 * SEC, 'toolu_bg'),
      liveReq('msg_end', STOP, WAKE_1H, 'end_turn'),
      humanPrompt(STOP + 90 * MIN),
    ]);

    const hook = replayHook([view], 10, LATER);

    expect({ busy: view.awayGaps.map((g) => g.busy), gaps: hook.gaps, counts: countsOf(rowOf(hook, 10)) }).toEqual({
      busy: [true],
      gaps: 1,
      counts: NEAR,
    });
  });

  const emptyRows: { name: string; sessions: SessionView[] }[] = [
    { name: 'a history with no session', sessions: [] },
    { name: 'a session that never ended its turn', sessions: [workingSession([MIN])] },
  ];

  it.each(emptyRows)('finds no gap in $name', ({ sessions }) => {
    expect(replayHook(sessions, 10, LATER).gaps).toBe(0);
  });
});

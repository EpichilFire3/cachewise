import { afterEach, describe, expect, it, vi } from 'vitest';
import { leftBehindOf, type LeftBehindRow } from '../core/leftBehind';
import type { ReplayResponse } from '../server/app';
import { compactionWith, standardNumbers } from './compactionCallFixtures';
import { compaction, getJson, HOUR, humanPrompt, loadFixture, oneSession, removeTempDirs, SEC, T0, type Usage } from './jsonl';
import { MIN, req, session } from './replayFixtures';
import { PRICED, requestLine } from './rewriteTotalsFixtures';

// Spec ui-declutter-and-cache-actions Behaviour 62: the cache held, unread, after the last request of each ended
// session and of each part of a conversation that a compaction ended. No request here has both cached and uncached input.

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const NOTHING: LeftBehindRow = { count: 0, tokens: 0, heldMs: 0 };

/** The time three hours after T0, when a session whose last request is at T0 has ended on either window. */
const LATER = T0 + 3 * HOUR;

describe('a session that has ended', () => {
  it('leaves the 240,000 tokens of its last request for its 1-hour window', () => {
    const ended = session([req('msg_1', T0, { write1h: 240_000 })]);

    expect(leftBehindOf([ended], LATER).ended).toEqual({ count: 1, tokens: 240_000, heldMs: HOUR });
  });

  it('leaves what its last request read and wrote together', () => {
    const grown = session([req('msg_1', T0 - 10 * MIN, { write1h: 100_000 }), req('msg_2', T0, { read: 100_000, write1h: 30_000 })]);

    expect(leftBehindOf([grown], LATER).ended).toEqual({ count: 1, tokens: 130_000, heldMs: HOUR });
  });

  it('is held for the window its cache was written on when its last request only reads', () => {
    const readLast = session([req('msg_1', T0 - 2 * MIN, { write5m: 90_000 }), req('msg_2', T0, { read: 90_000 })]);

    expect(leftBehindOf([readLast], LATER).ended).toEqual({ count: 1, tokens: 90_000, heldMs: 5 * MIN });
  });

  it('adds to the other ended sessions, each with its own window', () => {
    const long = session([req('msg_1', T0, { write1h: 240_000 })], [], 'sess-1');
    const short = session([req('msg_2', T0, { write5m: 60_000 })], [], 'sess-2');

    expect(leftBehindOf([long, short], LATER).ended).toEqual({ count: 2, tokens: 300_000, heldMs: HOUR + 5 * MIN });
  });

  const uncached: { what: string; lines: string[] }[] = [
    { what: 'and no request before it did', lines: [req('msg_1', T0, { input: 5_000 })] },
    { what: 'after one that wrote', lines: [req('msg_1', T0 - 2 * MIN, { write5m: 90_000 }), req('msg_2', T0, { input: 5_000 })] },
  ];

  it.each(uncached)('is counted with no tokens and no time when its last request cached nothing, $what', ({ lines }) => {
    expect(leftBehindOf([session(lines)], LATER).ended).toEqual({ count: 1, tokens: 0, heldMs: 0 });
  });
});

// "Its last request is older than that request's cache window."
describe('the end of the cache window', () => {
  const rows: { what: string; usage: Usage; ageMs: number; count: number }[] = [
    { what: 'counts nothing 1 ms before a 5-minute window is over', usage: { write5m: 50_000 }, ageMs: 5 * MIN - 1, count: 0 },
    { what: 'counts nothing at exactly 5 minutes', usage: { write5m: 50_000 }, ageMs: 5 * MIN, count: 0 },
    { what: 'counts the session 1 ms after a 5-minute window', usage: { write5m: 50_000 }, ageMs: 5 * MIN + 1, count: 1 },
    { what: 'counts nothing 1 ms before a 1-hour window is over', usage: { write1h: 50_000 }, ageMs: HOUR - 1, count: 0 },
    { what: 'counts nothing at exactly 1 hour', usage: { write1h: 50_000 }, ageMs: HOUR, count: 0 },
    { what: 'counts the session 1 ms after a 1-hour window', usage: { write1h: 50_000 }, ageMs: HOUR + 1, count: 1 },
  ];

  it.each(rows)('$what', ({ usage, ageMs, count }) => {
    expect(leftBehindOf([session([req('msg_1', T0, usage)])], T0 + ageMs).total.count).toBe(count);
  });
});

describe('a compaction', () => {
  // The session is still live a minute after its last request.
  it('leaves the 180,000 tokens of the last request before it for its 5-minute window', () => {
    const live = session([
      req('msg_1', T0, { write5m: 180_000 }),
      compactionWith(T0 + MIN, standardNumbers('auto')),
      req('msg_2', T0 + 2 * MIN, { write5m: 12_000 }),
    ]);

    expect(leftBehindOf([live], T0 + 3 * MIN)).toEqual({
      ended: NOTHING,
      summaries: { count: 1, tokens: 180_000, heldMs: 5 * MIN },
      total: { count: 1, tokens: 180_000, heldMs: 5 * MIN },
    });
  });

  it('is counted each time a session compacts', () => {
    const twice = session([
      req('msg_1', T0, { write5m: 180_000 }),
      compaction(T0 + MIN),
      req('msg_2', T0 + 2 * MIN, { write1h: 150_000 }),
      compaction(T0 + 3 * MIN),
      req('msg_3', T0 + 4 * MIN, { write1h: 12_000 }),
    ]);

    expect(leftBehindOf([twice], T0 + 5 * MIN).summaries).toEqual({ count: 2, tokens: 330_000, heldMs: HOUR + 5 * MIN });
  });

  // With no request after it, the compaction is the session's end: one cache, never in both rows.
  describe('that no request follows', () => {
    const summarised = session([req('msg_1', T0, { write5m: 180_000 }), compaction(T0 + MIN)]);

    it('is in no row while the window of the last request runs', () => {
      expect(leftBehindOf([summarised], T0 + 2 * MIN)).toEqual({ ended: NOTHING, summaries: NOTHING, total: NOTHING });
    });

    it('is counted once, as an ended session, after that window', () => {
      expect(leftBehindOf([summarised], LATER)).toEqual({
        ended: { count: 1, tokens: 180_000, heldMs: 5 * MIN },
        summaries: NOTHING,
        total: { count: 1, tokens: 180_000, heldMs: 5 * MIN },
      });
    });
  });

  it('leaves nothing when no request comes before it', () => {
    const opensWithOne = session([humanPrompt(T0 - SEC), compaction(T0), req('msg_1', T0 + MIN, { write1h: 12_000 })]);

    expect(leftBehindOf([opensWithOne], T0 + 2 * MIN).summaries).toEqual(NOTHING);
  });
});

describe('a session that compacted and then ended', () => {
  it('is counted once in each row, and the total adds the two', () => {
    const both = session([
      req('msg_1', T0 - 2 * MIN, { write5m: 180_000 }),
      compaction(T0 - MIN),
      req('msg_2', T0, { write1h: 240_000 }),
    ]);

    expect(leftBehindOf([both], LATER)).toEqual({
      ended: { count: 1, tokens: 240_000, heldMs: HOUR },
      summaries: { count: 1, tokens: 180_000, heldMs: 5 * MIN },
      total: { count: 2, tokens: 420_000, heldMs: HOUR + 5 * MIN },
    });
  });
});

// "Helper runs are not counted."
describe('a helper run', () => {
  it('leaves nothing, ended or compacted', () => {
    const run = [req('msg_r1', T0, { write5m: 70_000 }), compaction(T0 + MIN), req('msg_r2', T0 + 2 * MIN, { write5m: 20_000 })];
    const live = session([req('msg_1', LATER - MIN, { write1h: 240_000 })], [run]);

    expect(leftBehindOf([live], LATER)).toEqual({ ended: NOTHING, summaries: NOTHING, total: NOTHING });
  });

  it('does not keep its session from having ended', () => {
    const ended = session([req('msg_1', T0, { write1h: 240_000 })], [[req('msg_r1', LATER - MIN, { write5m: 70_000 })]]);

    expect(leftBehindOf([ended], LATER).ended).toEqual({ count: 1, tokens: 240_000, heldMs: HOUR });
  });
});

describe('with nothing cached', () => {
  const rows: { what: string; sessions: ReturnType<typeof session>[] }[] = [
    { what: 'a history with no session', sessions: [] },
    { what: 'a session with no request', sessions: [session([humanPrompt(T0)])] },
  ];

  it.each(rows)('$what leaves nothing', ({ sessions }) => {
    expect(leftBehindOf(sessions, LATER)).toEqual({ ended: NOTHING, summaries: NOTHING, total: NOTHING });
  });
});

describe('GET /api/replay', () => {
  // The logs load while the session is still inside its window; the answer is asked for after it.
  it('carries what a session left once it has ended', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0 + 10 * MIN);
    const loaded = await loadFixture(oneSession(requestLine('msg_1', T0, { write1h: 240_000 }, PRICED)));
    vi.setSystemTime(LATER);

    const body = await getJson<ReplayResponse>(loaded.app, '/api/replay');

    expect(body.replay.leftBehind).toEqual({
      ended: { count: 1, tokens: 240_000, heldMs: HOUR },
      summaries: NOTHING,
      total: { count: 1, tokens: 240_000, heldMs: HOUR },
    });
  });
});

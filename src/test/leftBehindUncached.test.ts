import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { leftBehindOf, type LeftBehindRow } from '../core/leftBehind';
import { Replay } from '../ui/screens/Replay';
import { compaction, HOUR, T0 } from './jsonl';
import { MIN, req, session } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { tableHeaded } from './statementText';
import { withBreaks } from './timeAxisRig';
import { costing, responseOf, sectionUnder } from './verdictFixtures';

// Spec ui-declutter-and-cache-actions Behaviour 98: a compacted part whose last request cached nothing. Parts that did
// cache something are in leftBehind.test.ts.

afterEach(() => {
  vi.useRealTimers();
});

const NOTHING: LeftBehindRow = { count: 0, tokens: 0, heldMs: 0 };
const EMPTY_PART: LeftBehindRow = { count: 1, tokens: 0, heldMs: 0 };

/** Three hours after T0, when a session whose last request is at T0 has ended on either window. */
const LATER = T0 + 3 * HOUR;

const uncached = (at: number): string => req('msg_u', at, { input: 5_000 });
const after = req('msg_after', T0, { write1h: 12_000 });

describe('a compacted part whose last request cached nothing', () => {
  const followed: { what: string; lines: string[]; now: number }[] = [
    { what: 'when that is its only request', lines: [uncached(T0 - 2 * MIN), compaction(T0 - MIN), after], now: LATER },
    { what: 'after a request that cached 90,000', lines: [req('msg_1', T0 - 4 * MIN, { write5m: 90_000 }), uncached(T0 - 2 * MIN), compaction(T0 - MIN), after], now: LATER },
    { what: 'while its session is still running', lines: [uncached(T0 - 2 * MIN), compaction(T0 - MIN), after], now: T0 + MIN },
  ];

  it.each(followed)('is counted once with no tokens and no time, $what', ({ lines, now }) => {
    expect(leftBehindOf([session(lines)], now).summaries).toEqual(EMPTY_PART);
  });

  const unfollowed: { what: string; now: number; ended: LeftBehindRow }[] = [
    { what: 'while its session is running', now: T0 + 2 * MIN, ended: NOTHING },
    { what: 'once its session has ended', now: LATER, ended: EMPTY_PART },
  ];

  it.each(unfollowed)('adds nothing to Summaries when no request follows it, $what', ({ now, ended }) => {
    const view = session([req('msg_1', T0 - 2 * MIN, { write5m: 90_000 }), uncached(T0), compaction(T0 + MIN)]);

    expect(leftBehindOf([view], now)).toEqual({ ended, summaries: NOTHING, total: ended });
  });
});

describe('the panel "Cache left behind"', () => {
  it('has the Count 1 with 0 tokens under Summaries', () => {
    const leftBehind = leftBehindOf([session([uncached(T0 - 2 * MIN), compaction(T0 - MIN), after])], LATER);

    const panel = sectionUnder(renderSeeded([[['replay'], responseOf(withBreaks(costing({})), leftBehind)]], createElement(Replay), NOW), 'cache left behind');

    const row = tableHeaded(panel, /^kind$/).rows.find(([kind]) => kind === 'summaries');
    expect(row?.slice(0, 3)).toEqual(['summaries', '1', '0']);
  });
});

import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HookRecord } from '../core/live';
import type { Money } from '../core/pricing';
import type { SessionDetailResponse } from '../server/app';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { compaction, HOUR, T0 } from './jsonl';
import { liveReq, liveSession, SESSION_ID, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { said } from './statementText';
import { sessionsResponse } from './themeScreens';

// Spec e2-tokens-first Behaviour 3, 7 and 16 and Failure 27: the logged notifications on Session detail. The
// input side of a request is its uncached input, reads and writes; its output is not part of it.

afterEach(() => {
  vi.useRealTimers();
});

const SECOND_AT = T0 + 20 * MIN;

/** Input sides 100,000 at T0, 123,500 at T0 + 20 min on the timeline after a compaction, and 150,000 at T0 + 40 min. */
const view = liveSession([
  liveReq('msg_1', T0, WAKE_1H),
  compaction(T0 + 10 * MIN),
  liveReq('msg_2', SECOND_AT, { input: 500, read: 120_000, write1h: 3_000, output: 7_000 }),
  liveReq('msg_3', T0 + 40 * MIN, { read: 150_000, output: 9_000 }),
]);

const exact = (value: number): Money => ({ point: value, low: value, high: value });

function fired(at: number, wakeNow: Money | null = exact(0.03), wakeCold: Money | null = exact(0.6)): HookRecord {
  return { kind: 'fired', sessionId: SESSION_ID, awayStart: T0, dueAt: at, at, delivered: true, tabOpen: true, channel: 'browser', wakeNow, wakeCold };
}

/** The text of Session detail with these notifications logged. */
function pageWith(...notifies: HookRecord[]): string {
  const detail: SessionDetailResponse = { ...view, notifies };
  return said(
    renderSeeded(
      [
        [['sessions'], sessionsResponse()],
        [['sessions', SESSION_ID], detail],
      ],
      createElement(SessionDetail, { id: SESSION_ID }),
      T0 + HOUR,
    ),
  );
}

describe('a logged notification', () => {
  const times: { when: string; at: number; tokens: string }[] = [
    { when: 'before it, with a later one in the log', at: T0 + 30 * MIN, tokens: '123,500' },
    { when: 'at the same moment', at: SECOND_AT, tokens: '123,500' },
    { when: 'before it when the next came a millisecond after', at: SECOND_AT - 1, tokens: '100,000' },
  ];

  it.each(times)('states the input side of the latest request $when', ({ at, tokens }) => {
    expect(pageWith(fired(at))).toContain(`wake cost now: re-reads ${tokens} tokens (about $0.03), after expiry: rewrites ${tokens} tokens (about $0.60)`);
  });

  it('writes both costs as ranges to two decimals', () => {
    const record = fired(T0 + 30 * MIN, { point: 0.2, low: 0.16, high: 0.25 }, { point: 0.6, low: 0.48, high: 0.75 });

    expect(pageWith(record)).toContain('wake cost now: re-reads 123,500 tokens (about $0.16 to $0.25), after expiry: rewrites 123,500 tokens (about $0.48 to $0.75)');
  });

  // Behaviour 7: the list's lead-in says it, so two rows add it to the page once.
  it('says at API prices once for the whole list', () => {
    const count = (text: string): number => text.split('at api prices').length - 1;

    expect(count(pageWith(fired(T0 + 25 * MIN), fired(T0 + 30 * MIN))) - count(pageWith())).toBe(1);
  });

  it('says the token count is not in the log when no request came before the notification', () => {
    expect(pageWith(fired(T0 - MIN))).toContain('token count not in the log: wake cost now about $0.03, after expiry about $0.60');
  });

  it('states no wake cost for a notification logged without one', () => {
    const text = pageWith(fired(T0 + 30 * MIN, null, null));

    expect({ listed: text.includes('browser'), wakeCost: text.includes('wake cost now'), notInLog: text.includes('token count not in the log') }).toEqual({
      listed: true,
      wakeCost: false,
      notInLog: false,
    });
  });
});

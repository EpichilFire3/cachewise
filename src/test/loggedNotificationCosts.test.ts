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

// Spec e2-tokens-first Behaviour 16 and Failure 27: the logged notifications on Session detail, their figures in the
// format of spec ui-declutter Behaviour 2 and 3 (ticket #93) and the words of its Behaviour 1. The input side of a request is its uncached input, reads
// and writes; its output is not part of it.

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

/**
 * The two logged costs with their count said once (spec ui-declutter Behaviour 5): the count, the cost now and the cost
 * after expiry, neither followed by a range. No spec line quotes the words between the two costs.
 */
const loggedCosts = (tokens: string, now: string, cold: string): RegExp =>
  new RegExp(`${tokens} tokens \\(~\\$${now}\\)(?:(?!${tokens})[^$])*~\\$${cold}(?!\\d| to )`);

/** The logged costs with the 60 characters on either side, where a notification's words about them stand. */
const aroundCosts = (page: string, costs: RegExp): string => new RegExp(`.{0,60}${costs.source}.{0,60}`).exec(page)?.[0] ?? '';

/** Every dollar figure the page prints, and every "no price". */
const figuresIn = (page: string): string[] => page.match(/\$[\d.,]*\d|no price/g) ?? [];

describe('a logged notification', () => {
  const times: { when: string; at: number; tokens: string }[] = [
    { when: 'before it, with a later one in the log', at: T0 + 30 * MIN, tokens: '124k' },
    { when: 'at the same moment', at: SECOND_AT, tokens: '124k' },
    { when: 'before it when the next came a millisecond after', at: SECOND_AT - 1, tokens: '100k' },
  ];

  it.each(times)('states the input side of the latest request $when', ({ at, tokens }) => {
    expect(pageWith(fired(at))).toMatch(loggedCosts(tokens, '0\\.03', '0\\.60'));
  });

  // Spec ui-declutter-and-cache-actions Behaviour 1: "The cost of a Cold return is worded "re-read"; a Warm one "reuses"",
  // and no screen says "wake cost".
  it('words the cost now as reuses and the cost after expiry as a re-read', () => {
    const page = pageWith(fired(T0 + 30 * MIN));

    const row = aroundCosts(page, loggedCosts('124k', '0\\.03', '0\\.60'));
    expect({ warm: /\breuses\b/.test(row), cold: /\bre-reads?\b/.test(row), wakeCost: page.includes('wake cost') }).toEqual({ warm: true, cold: true, wakeCost: false });
  });

  it('writes the point of both costs to two decimals, with no range', () => {
    const record = fired(T0 + 30 * MIN, { point: 0.2, low: 0.16, high: 0.25 }, { point: 0.6, low: 0.48, high: 0.75 });

    const page = pageWith(record);

    expect(page).toMatch(loggedCosts('124k', '0\\.20', '0\\.60'));
    expect(page).not.toMatch(/\$0\.(?:16|48) to /);
  });

  // Spec ui-declutter Behaviour 8: the screen's own line says it, so a list of two rows says it no more.
  it('says at API prices once on the page, whatever the list holds', () => {
    const count = (text: string): number => text.split('at api prices').length - 1;

    expect(count(pageWith(fired(T0 + 25 * MIN), fired(T0 + 30 * MIN)))).toBe(1);
  });

  it('says the token count is not in the log when no request came before the notification', () => {
    expect(pageWith(fired(T0 - MIN))).toMatch(/token count not in the log[^$]*~\$0\.03(?!\d)[^$]*~\$0\.60(?!\d)/);
  });

  it('states no cost for a notification logged without one', () => {
    const text = pageWith(fired(T0 + 30 * MIN, null, null));

    expect({ listed: text.includes('browser'), figures: figuresIn(text), notInLog: text.includes('token count not in the log') }).toEqual({
      listed: true,
      figures: figuresIn(pageWith()),
      notInLog: false,
    });
  });
});

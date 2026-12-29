import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards } from '../core/live';
import { LiveCard } from '../ui/components/LiveCard';
import { HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { said } from './statementText';

// Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 90: "A Cold card whose model has no price ends "(no price)",
// with or without a date in its sentence." The window ended at 11:00 UTC on 5 December; the date came into the sentence
// from 12 hours on, and liveSentence.test.ts allows it there without asking for it. Text is lower case.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('a Cold card with no price', () => {
  const rows: { when: string; since: number }[] = [
    { when: 'a minute after its window ended', since: MIN },
    { when: '13 hours after its window ended', since: 13 * HOUR },
  ];

  it.each(rows)('ends "(no price)" $when', ({ since }) => {
    const builtAt = T0 + 61 * MIN;
    const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn', 'model-none')]);
    const [card] = buildLiveCards([view], { 'sess-1': builtAt - MIN }, ctxAt(builtAt));
    if (card === undefined) throw new Error('the fixture session is not live');

    const text = said(renderSeeded([], createElement(LiveCard, { card }), T0 + HOUR + since));

    expect(text).toMatch(/cold since (?:5 dec )?11:00\. the next message re-reads 100k tokens \(no price\)/);
  });
});

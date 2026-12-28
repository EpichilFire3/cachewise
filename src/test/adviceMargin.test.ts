import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildGate, buildLiveCards, type LiveCard as Card } from '../core/live';
import type { ClosedAway } from '../core/replayCharts';
import { LiveCard } from '../ui/components/LiveCard';
import { HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN, times } from './replayFixtures';
import { renderSeeded } from './screens';
import { said } from './statementText';

// Spec Behaviour 36 (ticket #98): "The card has no sentence about the person's history of breaks", whatever the
// number of counted breaks and however long they were. Breaks of 10 minutes end before the 1-hour expiry, breaks of
// 10 hours do not. A break with a background task running is not counted. The window of the request at T0 (10:00 UTC)
// ends at 11:00. Text is lower case.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const NOW = T0 + 2 * MIN;

function breaks(count: number, durationMs: number, busy = false): ClosedAway[] {
  return times(count, durationMs).map((ms, k) => ({ end: T0 - (k + 1) * 24 * HOUR, durationMs: ms, busy }));
}

/** A priced card waiting for the user two minutes after an end of turn, with the gate built from the closed away gaps. */
function waitingCard(closed: ClosedAway[]): Card {
  const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);
  const [card] = buildLiveCards([view], { 'sess-1': NOW - MIN }, ctxAt(NOW, buildGate(closed)));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

describe('a Warm card by the number of counted breaks', () => {
  const rows: { name: string; closed: ClosedAway[] }[] = [
    { name: '29 breaks of 10 minutes', closed: breaks(29, 10 * MIN) },
    { name: '30 breaks of 10 minutes', closed: breaks(30, 10 * MIN) },
    { name: '29 breaks of 10 hours', closed: breaks(29, 10 * HOUR) },
    { name: '30 breaks of 10 hours', closed: breaks(30, 10 * HOUR) },
    { name: '29 breaks and a 30th with a background task running', closed: [...breaks(29, 10 * MIN), ...breaks(1, 10 * MIN, true)] },
  ];

  it.each(rows)('has its one sentence and none about the breaks after $name', ({ closed }) => {
    const text = said(renderSeeded([], createElement(LiveCard, { card: waitingCard(closed) }), NOW));

    expect({ sentence: text.includes('warm until 11:00.'), history: text.match(/\bbreaks?\b|\byour history\b/g) ?? [] }).toEqual({ sentence: true, history: [] });
  });
});

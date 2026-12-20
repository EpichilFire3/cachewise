import { describe, expect, it } from 'vitest';
import { buildGate, buildLiveCards, type LiveCard as Card } from '../core/live';
import { historyLine } from '../core/liveSentence';
import type { ClosedAway } from '../core/replayCharts';
import { HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN, times } from './replayFixtures';

// Spec L1 Behaviour 8, 9 and 10 (ticket #81, replaces the 5% margin this file held): on a waiting, warm, priced
// card the number of counted breaks alone decides between the history sentence (30 or more) and the caption
// (fewer). Breaks of 10 minutes end before the 1-hour expiry, where a keep-warm ping pays; breaks of 10 hours
// do not. The line's kind is the same for both. A break with a background task running is not counted.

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

describe('historyLine by the number of counted breaks', () => {
  const rows: { name: string; closed: ClosedAway[]; kind: 'sentence' | 'caption' }[] = [
    { name: '29 breaks of 10 minutes', closed: breaks(29, 10 * MIN), kind: 'caption' },
    { name: '30 breaks of 10 minutes', closed: breaks(30, 10 * MIN), kind: 'sentence' },
    { name: '29 breaks of 10 hours', closed: breaks(29, 10 * HOUR), kind: 'caption' },
    { name: '30 breaks of 10 hours', closed: breaks(30, 10 * HOUR), kind: 'sentence' },
    { name: '29 breaks and a 30th with a background task running', closed: [...breaks(29, 10 * MIN), ...breaks(1, 10 * MIN, true)], kind: 'caption' },
  ];

  it.each(rows)('gives the $kind after $name', ({ closed, kind }) => {
    expect(historyLine(waitingCard(closed), NOW)?.kind).toBe(kind);
  });
});

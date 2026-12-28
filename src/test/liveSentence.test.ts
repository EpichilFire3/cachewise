import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type Gate, type LiveCard as Card } from '../core/live';
import { leadSentence } from '../core/liveSentence';
import type { SessionView } from '../core/sessions';
import { costStatement } from '../core/wording';
import { HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, NO_ADVICE, WAKE_1H } from './liveFixtures';
import { MIN, times } from './replayFixtures';
import { wideSession } from './wideCostFixtures';

// Spec Behaviour 36 (ticket #98) and spec e6-live-card Failure 32 and 36: the words of a Live card, from the pure
// function the server and the interface share. The last request is at T0 (Sat 5 Dec 2026, 10:00 UTC) with 100,000
// input-side tokens written for 1 hour at $3 per million x2, so the cost is $0.60 and the window ends at 11:00.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const NOW = T0 + 2 * MIN;
const EXPIRY = T0 + HOUR;
const UNPRICED_MODEL = 'model-none';

const gateOf = (history: number[]): Gate => ({ history, closed: history.length });

function cardOf(view: SessionView, builtAt: number, gate: Gate = NO_ADVICE): Card {
  const [card] = buildLiveCards([view], { [view.id]: builtAt - MIN }, ctxAt(builtAt, gate));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

/** A session of one request at T0 and whatever came after it. */
function sessionOf(stop: string, after: string[] = [], model?: string): SessionView {
  return liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, stop, model), ...after]);
}

/** The sentence as a reader sees it in Regular: its pieces joined as they are, its figure worded by the shared cost statement (spec ui-declutter Behaviour 2 and 3, ticket #93). */
function lead(card: Card, now: number): string {
  const { before, figure, after } = leadSentence(card, now);
  return `${before}${figure === null ? '' : costStatement(figure.tokens, figure.cost)}${after}`;
}

const WORKING = 'Claude is working. Nothing to do.';
const WARM = 'Warm until 11:00. A late reply re-reads 100K tokens (~$0.60).';
const COLD = 'Cold since 11:00. The next message re-reads 100K tokens (~$0.60).';

describe('leadSentence', () => {
  const COLD_NOW = T0 + 61 * MIN;
  // Behaviour 36 gives a Cold card one sentence, whoever's turn it was.
  const rows: { name: string; view: () => SessionView; now: number; text: string }[] = [
    { name: 'a working session', view: () => sessionOf('tool_use'), now: NOW, text: WORKING },
    { name: 'an ended turn a prompt was then sent to, in its window', view: () => sessionOf('end_turn', [humanPrompt(T0 + 30 * SEC)]), now: NOW, text: WORKING },
    { name: 'a waiting, warm session', view: () => sessionOf('end_turn'), now: NOW, text: WARM },
    { name: 'a cold session whose ended turn still awaits a prompt', view: () => sessionOf('end_turn'), now: COLD_NOW, text: COLD },
    { name: 'a cold session whose turn had not ended', view: () => sessionOf('tool_use'), now: COLD_NOW, text: COLD },
    { name: 'a cold session a prompt was sent to while warm', view: () => sessionOf('end_turn', [humanPrompt(T0 + 30 * MIN)]), now: COLD_NOW, text: COLD },
    { name: 'a cold session a prompt was sent to after it cooled', view: () => sessionOf('end_turn', [humanPrompt(T0 + 70 * MIN)]), now: T0 + 71 * MIN, text: COLD },
  ];

  it.each(rows)('words the sentence of $name', ({ view, now, text }) => {
    expect(lead(cardOf(view(), now), now)).toBe(text);
  });

  // The cost is $0.80, from $0.64 to $1.00: spec ui-declutter Behaviour 3 shows the point and no range.
  it('states the point of the cost when the price is unverified', () => {
    expect(lead(cardOf(wideSession('end_turn'), NOW), NOW)).toBe('Warm until 11:00. A late reply re-reads 100K tokens (~$0.80).');
  });

  // The write price of the window: 2,000 + 180,000 + 18,000 = 200,000 tokens at $3 per million x1.25 = $0.75.
  it('prices a 5-minute window at the 5-minute write price', () => {
    const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, { input: 2_000, read: 180_000, write5m: 18_000, output: 5_000 }, 'end_turn')]);

    expect(lead(cardOf(view, NOW), NOW)).toBe('Warm until 10:05. A late reply re-reads 200K tokens (~$0.75).');
  });

  // Ticket #93: "Calculations keep the point, low and high of every cost; rounding happens only at display."
  it('gives the unrounded tokens and the point, low and high of their cost as the figure', () => {
    expect(leadSentence(cardOf(wideSession('end_turn'), NOW), NOW).figure).toEqual({
      tokens: 100_000,
      cost: { point: expect.closeTo(0.8, 9), low: expect.closeTo(0.64, 9), high: expect.closeTo(1, 9) },
    });
  });

  // Spec e6-live-card Behaviour 5: "a window ending at 20:13:45 reads 20:13".
  it('rounds the time down to the minute', () => {
    const at = Date.parse('2026-12-05T19:13:45.000Z');
    const view = liveSession([humanPrompt(at - SEC), liveReq('msg_1', at, WAKE_1H, 'end_turn')]);

    expect(lead(cardOf(view, at + MIN), at + MIN)).toMatch(/^Warm until 20:13\./);
  });

  // Behaviour 36 quotes "Cold since <HH:MM>." alone; e6-live-card Behaviour 5 put the date before the time from 12 hours on.
  // Whether the date stays is not said (ledger Ruling R1-2), so from 12 hours on the time is asserted and the date allowed.
  const ages: { name: string; since: number; text: RegExp }[] = [
    { name: 'a second under 12 hours ago', since: 12 * HOUR - SEC, text: /^Cold since 11:00\. The next message re-reads 100K tokens \(~\$0\.60\)\.$/ },
    { name: 'exactly 12 hours ago', since: 12 * HOUR, text: /^Cold since (?:5 Dec )?11:00\. The next message re-reads 100K tokens \(~\$0\.60\)\.$/ },
  ];

  it.each(ages)('says since when a card is cold for a window that ended $name', ({ since, text }) => {
    const card = cardOf(sessionOf('end_turn'), T0 + 61 * MIN);

    expect(lead(card, EXPIRY + since)).toMatch(text);
  });

  // Failure 36, on a card built while warm and read at a later clock.
  const edges: { name: string; now: number; text: string }[] = [
    { name: 'still warm at the instant its window ends', now: EXPIRY, text: WARM },
    { name: 'cold a millisecond later', now: EXPIRY + 1, text: COLD },
  ];

  it.each(edges)('reads $name', ({ now, text }) => {
    expect(lead(cardOf(sessionOf('end_turn'), NOW), now)).toBe(text);
  });

  // Failure 32, and spec ui-declutter Failure 4, which quotes "no price"; what follows it in the brackets is not quoted.
  const unpriced: { state: string; now: number; text: RegExp }[] = [
    { state: 'waiting', now: NOW, text: /^Warm until 11:00\. A late reply re-reads 100K tokens \(no price[^()$]*\)\.$/ },
    { state: 'cold', now: T0 + 61 * MIN, text: /^Cold since 11:00\. The next message re-reads 100K tokens \(no price[^()$]*\)\.$/ },
  ];

  it.each(unpriced)('says there is no price on a $state session of a model with none', ({ now, text }) => {
    expect(lead(cardOf(sessionOf('end_turn', [], UNPRICED_MODEL), now), now)).toMatch(text);
  });

  // Behaviour 36: "The card has no sentence about the person's history of breaks." Two minutes away, 58 left: breaks of
  // 1 minute did not last this long, those of 10 minutes end before 11:00 and those of 10 hours after it.
  const histories: { name: string; history: number[] }[] = [
    { name: 'a return is likely', history: [...times(5, MIN), ...times(5, 10 * MIN), ...times(40, 10 * HOUR)] },
    { name: 'a return is unlikely', history: [...times(2, 10 * MIN), ...times(38, 10 * HOUR)] },
    { name: 'no break lasted this long', history: times(31, MIN) },
    { name: '29 breaks are counted', history: times(29, 10 * MIN) },
  ];

  it.each(histories)('words the same sentence when $name', ({ history }) => {
    expect(lead(cardOf(sessionOf('end_turn'), NOW, gateOf(history)), NOW)).toBe(WARM);
  });
});

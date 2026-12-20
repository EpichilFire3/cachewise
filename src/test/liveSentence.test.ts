import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type Gate, type LiveCard as Card } from '../core/live';
import { historyLine, leadSentence } from '../core/liveSentence';
import type { ModelPrice } from '../core/pricing';
import { buildSession, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import { HOUR, humanPrompt, jsonl, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, NO_ADVICE, WAKE_1H } from './liveFixtures';
import { MIN, times } from './replayFixtures';
import { wideSession } from './wideCostFixtures';

// Spec e6-live-card Behaviour 1 to 11 and Failure 32 and 36 (ticket #81): the words of a Live card, from the pure
// functions the server and the interface share. The last request is at T0 (Sat 5 Dec 2026, 10:00 UTC) with 100,000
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

/** The sentence as a reader sees it: its three pieces joined as they are. */
function lead(card: Card, now: number): string {
  const { before, figure, after } = leadSentence(card, now);
  return `${before}${figure}${after}`;
}

const WORKING = 'Claude is working. Nothing to do: each request it sends keeps the cache warm.';
const REPLY = 'Reply by 11:00 to stay warm. After that the next message reads 100,000 tokens (about $0.60 at API prices) from scratch.';
const COLD_YOURS = 'Went cold at 11:00. The next message reads 100,000 tokens (about $0.60 at API prices) from scratch.';
const COLD_CLAUDES = "Went cold at 11:00. Claude's next request reads 100,000 tokens (about $0.60 at API prices) from scratch.";

describe('leadSentence', () => {
  const COLD_NOW = T0 + 61 * MIN;
  const rows: { name: string; view: () => SessionView; now: number; text: string }[] = [
    { name: 'a working session', view: () => sessionOf('tool_use'), now: NOW, text: WORKING },
    { name: 'an ended turn a prompt was then sent to, in its window', view: () => sessionOf('end_turn', [humanPrompt(T0 + 30 * SEC)]), now: NOW, text: WORKING },
    { name: 'a waiting, warm session', view: () => sessionOf('end_turn'), now: NOW, text: REPLY },
    { name: 'a cold session whose ended turn still awaits a prompt', view: () => sessionOf('end_turn'), now: COLD_NOW, text: COLD_YOURS },
    { name: 'a cold session whose turn had not ended', view: () => sessionOf('tool_use'), now: COLD_NOW, text: COLD_CLAUDES },
    { name: 'a cold session a prompt was sent to while warm', view: () => sessionOf('end_turn', [humanPrompt(T0 + 30 * MIN)]), now: COLD_NOW, text: COLD_CLAUDES },
    { name: 'a cold session a prompt was sent to after it cooled', view: () => sessionOf('end_turn', [humanPrompt(T0 + 70 * MIN)]), now: T0 + 71 * MIN, text: COLD_CLAUDES },
  ];

  it.each(rows)('words the lead of $name', ({ view, now, text }) => {
    expect(lead(cardOf(view(), now), now)).toBe(text);
  });

  // Behaviour 2's cost is a range where the price is one: $0.80, from 0.8x to 1.25x.
  it('states the cost as a range when the price is unverified', () => {
    expect(lead(cardOf(wideSession('end_turn'), NOW), NOW)).toBe(
      'Reply by 11:00 to stay warm. After that the next message reads 100,000 tokens (about $0.64 to $1.00 at API prices) from scratch.',
    );
  });

  // The write price of the window: 2,000 + 180,000 + 18,000 = 200,000 tokens at $3 per million x1.25 = $0.75.
  it('prices a 5-minute window at the 5-minute write price', () => {
    const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, { input: 2_000, read: 180_000, write5m: 18_000, output: 5_000 }, 'end_turn')]);

    expect(lead(cardOf(view, NOW), NOW)).toBe(
      'Reply by 10:05 to stay warm. After that the next message reads 200,000 tokens (about $0.75 at API prices) from scratch.',
    );
  });

  it('gives the cost statement as the figure', () => {
    expect(leadSentence(cardOf(sessionOf('end_turn'), NOW), NOW).figure).toBe('100,000 tokens (about $0.60 at API prices)');
  });

  // Behaviour 5: "a window ending at 20:13:45 reads 20:13".
  it('rounds the time down to the minute', () => {
    const at = Date.parse('2026-12-05T19:13:45.000Z');
    const view = liveSession([humanPrompt(at - SEC), liveReq('msg_1', at, WAKE_1H, 'end_turn')]);

    expect(lead(cardOf(view, at + MIN), at + MIN)).toMatch(/^Reply by 20:13 to stay warm\./);
  });

  // Behaviour 5: "ended 12 hours ago or more" gives the day-and-time form of "cold since".
  const ages: { name: string; since: number; opening: string }[] = [
    { name: 'a second under 12 hours ago', since: 12 * HOUR - SEC, opening: 'Went cold at 11:00.' },
    { name: 'exactly 12 hours ago', since: 12 * HOUR, opening: 'Went cold at Sat 5 Dec 11:00.' },
  ];

  it.each(ages)('opens with $opening for a window that ended $name', ({ since, opening }) => {
    const card = cardOf(sessionOf('end_turn'), T0 + 61 * MIN);

    expect(lead(card, EXPIRY + since)).toBe(`${opening} The next message reads 100,000 tokens (about $0.60 at API prices) from scratch.`);
  });

  // Failure 36, on a card built while warm and read at a later clock.
  const edges: { name: string; now: number; text: string }[] = [
    { name: 'still warm at the instant its window ends', now: EXPIRY, text: REPLY },
    { name: 'cold a millisecond later', now: EXPIRY + 1, text: COLD_YOURS },
  ];

  it.each(edges)('reads $name', ({ now, text }) => {
    expect(lead(cardOf(sessionOf('end_turn'), NOW), now)).toBe(text);
  });

  // Failure 32.
  const unpriced: { state: string; now: number; text: string }[] = [
    { state: 'waiting', now: NOW, text: 'Reply by 11:00 to stay warm. After that the next message reads 100,000 tokens (no price for this model) from scratch.' },
    { state: 'cold', now: T0 + 61 * MIN, text: 'Went cold at 11:00. The next message reads 100,000 tokens (no price for this model) from scratch.' },
  ];

  it.each(unpriced)('says there is no price on a $state session of a model with none', ({ now, text }) => {
    expect(lead(cardOf(sessionOf('end_turn', [], UNPRICED_MODEL), now), now)).toBe(text);
  });
});

// Two minutes away, 58 left: breaks of 1 minute did not last this long, those of 10 minutes end before 11:00 and those
// of 10 hours after it. The break-even threshold is the read price over write less read: 0.1 / 1.9, about 5.3%.

/** 50 counted breaks, 45 of which lasted this long, 5 of those ending before expiry: 5 / 45 is 11%. */
const WORTH = [...times(5, MIN), ...times(5, 10 * MIN), ...times(40, 10 * HOUR)];

/** 40 counted breaks, 2 of which end before expiry: 5%, below the threshold. */
const COOL = [...times(2, 10 * MIN), ...times(38, 10 * HOUR)];

const waitingWith = (history: number[]): Card => cardOf(sessionOf('end_turn'), NOW, gateOf(history));

/** The history line as a reader sees it: its three pieces joined as they are; undefined when the card has none. */
function historyText(card: Card, now: number): string | undefined {
  const line = historyLine(card, now);
  return line === null ? undefined : `${line.before}${line.figure}${line.after}`;
}

describe('historyLine', () => {
  const rows: { name: string; history: number[]; text: string }[] = [
    {
      name: 'a return is likely enough',
      history: WORTH,
      text: 'Going by your history, it is worth returning: 11% of your breaks that lasted this long ended before the cache would go cold.',
    },
    {
      name: 'a return is too unlikely',
      history: COOL,
      text: 'Going by your history, it is fine to let it cool: only 5% of your breaks that lasted this long ended before the cache would go cold.',
    },
    {
      name: 'no break lasted this long',
      history: times(31, MIN),
      text: 'Going by your history, it is fine to let it cool: none of your 31 breaks lasted this long.',
    },
    { name: '29 breaks are counted', history: times(29, 10 * MIN), text: 'from prices, not yet from your history (29 of 30 breaks seen)' },
    { name: 'no break is counted', history: [], text: 'from prices, not yet from your history (0 of 30 breaks seen)' },
  ];

  it.each(rows)('words the line when $name', ({ history, text }) => {
    expect(historyText(waitingWith(history), NOW)).toBe(text);
  });

  // "At or above the break-even threshold": a read price of half the input price makes it 0.5 / (2 - 0.5) = 1/3, and
  // 10 of 30 breaks end before expiry.
  it('says worth returning when the chance equals the threshold', () => {
    const price: ModelPrice = { inputPerM: 3, outputPerM: 15, write5mMult: 1.25, write1hMult: 2, readMult: 0.5, checked: '2026-11-30', verified: true };
    const text = jsonl(humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn', 'model-half'));
    const view = buildSession('sess-1', 'proj-a', parseTranscript(text), [], { 'model-half': price }).view;
    const card = cardOf(view, NOW, gateOf([...times(10, 10 * MIN), ...times(20, 10 * HOUR)]));

    expect(historyText(card, NOW)).toBe(
      'Going by your history, it is worth returning: 33% of your breaks that lasted this long ended before the cache would go cold.',
    );
  });

  // Behaviour 8: the working gives the breaks counted, those that lasted this long, and how the threshold is made.
  it('gives the counts and the threshold in the working of a history sentence', () => {
    const tip = historyLine(waitingWith(WORTH), NOW)?.tip ?? '';
    const markers = [/\b50\b/, /\b45\b/, /\b5(?:\.\d+)?\s?%|\b0\.05\d*/, /\bread/i, /\bwrit/i];

    expect(markers.filter((marker) => !marker.test(tip))).toEqual([]);
  });

  // Behaviour 9: what a break is, and that those with a background task running are not counted.
  it('says what a break is in the working of the caption', () => {
    const tip = historyLine(waitingWith([]), NOW)?.tip ?? '';
    const markers = [/\breply\b/i, /\bprompt\b/i, /\bbackground task/i, /\bnot\b/i];

    expect(markers.filter((marker) => !marker.test(tip))).toEqual([]);
  });

  // Behaviour 8, 9 and 11 and Failure 32: only a card that is waiting, warm and priced has the line.
  const without: { name: string; view: () => SessionView; builtAt: number; now: number }[] = [
    { name: 'working', view: () => sessionOf('tool_use'), builtAt: NOW, now: NOW },
    { name: 'working since a prompt was sent', view: () => sessionOf('end_turn', [humanPrompt(T0 + 30 * SEC)]), builtAt: NOW, now: NOW },
    { name: 'cold', view: () => sessionOf('end_turn'), builtAt: T0 + 61 * MIN, now: T0 + 61 * MIN },
    { name: 'built warm and gone cold since', view: () => sessionOf('end_turn'), builtAt: NOW, now: EXPIRY + 1 },
    { name: 'of a model with no price', view: () => sessionOf('end_turn', [], UNPRICED_MODEL), builtAt: NOW, now: NOW },
  ];

  it.each(without)('gives no history sentence on a card that is $name', ({ view, builtAt, now }) => {
    expect(historyLine(cardOf(view(), builtAt, gateOf(WORTH)), now)).toBeNull();
  });

  it.each(without)('gives no caption on a card that is $name', ({ view, builtAt, now }) => {
    expect(historyLine(cardOf(view(), builtAt), now)).toBeNull();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type Gate, type LiveCard as Card } from '../core/live';
import { LiveCard } from '../ui/components/LiveCard';
import { withClass } from './continueFixtures';
import { humanPrompt, HOUR, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, NO_ADVICE, textOf, WAKE_1H } from './liveFixtures';
import { MIN, times } from './replayFixtures';
import { popovers } from './screens';
import { costOfRow, said, tableHeaded } from './statementText';

// Spec Behaviour 35 to 37 and 39 (ticket #98): the card's state words, warmth countdown, pending warning with a cancel
// button, costs and sentence. The clock the card ticks from is pinned to the `now` the card was built at. The request is
// at T0 (10:00 UTC). Price: $3 per million, C = 100,000, 1-hour window: now $0.03, after expiry (11:00) $0.60.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function cardAt(stop: string, now: number, gate: Gate = NO_ADVICE, notifyDue: Record<string, number> = {}): Card {
  const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, stop)]);
  const [card] = buildLiveCards([view], { 'sess-1': now - MIN }, ctxAt(now, gate, notifyDue));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

function render(card: Card, now: number): string {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(LiveCard, { card })));
}

const WORKING_NOW = T0 + 2 * MIN;

/** A gate of `counted` breaks, 3 of 10 minutes (ending before the 1-hour expiry) and the rest of 10 hours. */
function gateOf(counted: number): Gate {
  const history = [...times(3, 10 * MIN), ...times(counted - 3, 10 * HOUR)];
  return { history, closed: history.length };
}

describe('LiveCard markup', () => {
  // Ticket #94, spec L1 Behaviour 1: "The interface names a session's cache state with exactly three words: Working,
  // Warm, Cold." The chip is read alone, since the card's sentences use the words too.
  const chipRows: { state: string; stop: string; word: string }[] = [
    { state: 'working', stop: 'tool_use', word: 'working' },
    { state: 'waiting', stop: 'end_turn', word: 'warm' },
  ];

  it.each(chipRows)('reads $word on the chip of a $state card', ({ stop, word }) => {
    const [chip] = withClass(render(cardAt(stop, WORKING_NOW), WORKING_NOW), 'badge').map(said);

    expect(chip).toBe(word);
  });

  it('reads cold since on a cold card', () => {
    const now = T0 + 61 * MIN;

    expect(textOf(render(cardAt('end_turn', now), now))).toContain('cold since');
  });

  // AC1 with Ruling 1: 58 minutes left reads as minutes and seconds. Behaviour 35: the countdown is there "while Warm".
  it('counts down 58:00 two minutes after a 1-hour write', () => {
    const card = cardAt('end_turn', WORKING_NOW);

    expect(textOf(render(card, WORKING_NOW))).toContain('58:00');
  });

  // Behaviour 37 quotes "Warning at <HH:MM>"; the notify is due at 10:06.
  it('shows Warning at 10:06 for a notify due then', () => {
    const card = cardAt('end_turn', WORKING_NOW, NO_ADVICE, { 'sess-1': T0 + 6 * MIN });

    expect(said(render(card, WORKING_NOW))).toContain('warning at 10:06');
  });

  it('shows a cancel button beside a pending notify', () => {
    const card = cardAt('end_turn', WORKING_NOW, NO_ADVICE, { 'sess-1': WORKING_NOW + 3 * MIN + 40 * SEC });

    const buttons = [...render(card, WORKING_NOW).matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => textOf(m[1] ?? ''));

    expect(buttons.some((b) => b.includes('cancel'))).toBe(true);
  });

  // Behaviour 39: the rows "Reply now" and "Reply after <HH:MM>" of the cost table.
  it('shows the cost of a reply now and of one after the window ends, to the cent', () => {
    const table = tableHeaded(render(cardAt('end_turn', WORKING_NOW), WORKING_NOW), /^when$/);

    expect({ now: costOfRow(table, 'reply now').cost, after: costOfRow(table, 'reply after 11:00').cost }).toEqual({ now: '~$0.03', after: '~$0.60' });
  });

  // Spec ui-declutter Behaviour 6 and Failure 4 (ticket #93): a tooltip holds no price, formula or advice; at a confirmed
  // price it holds the exact token count only.
  it.each([{ counted: 29 }, { counted: 30 }])('holds an exact token count and nothing else in every tooltip, at $counted counted breaks', ({ counted }) => {
    const tooltips = popovers(render(cardAt('end_turn', WORKING_NOW, gateOf(counted)), WORKING_NOW));

    expect({ any: tooltips.length > 0, other: tooltips.filter((text) => !/^\d[\d,]* tokens\.$/.test(text)) }).toEqual({ any: true, other: [] });
  });

  // Behaviour 36 quotes "Warm until <HH:MM>. A late reply re-reads <T> tokens (<estimate>)."; the cost is the one after
  // expiry, $0.60. Each break count gives the same sentence.
  it.each([{ counted: 29 }, { counted: 30 }])('says until when a waiting card is warm and the cost of a late reply, at $counted counted breaks', ({ counted }) => {
    const card = cardAt('end_turn', WORKING_NOW, gateOf(counted));

    expect(said(render(card, WORKING_NOW))).toContain('warm until 11:00. a late reply re-reads 100k tokens (~$0.60).');
  });

  // Behaviour 36: "The card has no sentence about the person's history of breaks."
  it.each([{ counted: 29 }, { counted: 30 }])('says nothing of the breaks at $counted counted breaks', ({ counted }) => {
    const card = cardAt('end_turn', WORKING_NOW, gateOf(counted));

    expect(said(render(card, WORKING_NOW)).match(/\bbreaks?\b|\byour history\b/g) ?? []).toEqual([]);
  });

  // Spec L1 Behaviour 10: the "calculator only" badge no longer exists. Popovers are read too.
  it.each([{ counted: 29 }, { counted: 30 }])('says calculator only nowhere at $counted counted breaks', ({ counted }) => {
    const card = cardAt('end_turn', WORKING_NOW, gateOf(counted));

    expect(textOf(render(card, WORKING_NOW))).not.toContain('calculator only');
  });
});

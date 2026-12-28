import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type Gate, type LiveCard as Card } from '../core/live';
import { historyLine } from '../core/liveSentence';
import { LiveCard } from '../ui/components/LiveCard';
import { withClass } from './continueFixtures';
import { humanPrompt, HOUR, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, NO_ADVICE, textOf, WAKE_1H } from './liveFixtures';
import { MIN, times } from './replayFixtures';
import { popovers } from './screens';
import { said } from './statementText';

// Spec Behaviour 24, 25 and 30, and spec L1 Behaviour 2 and 8 to 10: the card's state words, warmth countdown,
// pending notify with a cancel button, wake costs, lead and history line. The clock the card ticks from is pinned to the
// `now` the card was built at. Price: $3 per million, C = 100,000, 1-hour window: now $0.03, after
// expiry $0.60, penalty $0.57.

afterEach(() => {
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

  // AC1 with Ruling 1: 58 minutes left reads as minutes and seconds.
  it('counts down 58:00 two minutes after a 1-hour write', () => {
    const card = cardAt('tool_use', WORKING_NOW);

    expect(textOf(render(card, WORKING_NOW))).toContain('58:00');
  });

  // Behaviour 30 quotes "notify in 3:40".
  it('shows notify in 3:40 under the countdown', () => {
    const card = cardAt('end_turn', WORKING_NOW, NO_ADVICE, { 'sess-1': WORKING_NOW + 3 * MIN + 40 * SEC });

    expect(textOf(render(card, WORKING_NOW))).toContain('notify in 3:40');
  });

  it('shows a cancel button beside a pending notify', () => {
    const card = cardAt('end_turn', WORKING_NOW, NO_ADVICE, { 'sess-1': WORKING_NOW + 3 * MIN + 40 * SEC });

    const buttons = [...render(card, WORKING_NOW).matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => textOf(m[1] ?? ''));

    expect(buttons.some((b) => b.includes('cancel'))).toBe(true);
  });

  it('shows the wake cost now, after expiry and the penalty to the cent', () => {
    const card = cardAt('end_turn', WORKING_NOW);

    const text = textOf(render(card, WORKING_NOW));

    expect(['$0.03', '$0.60', '$0.57'].filter((v) => !text.includes(v))).toEqual([]);
  });

  // Spec ui-declutter Behaviour 6 and Failure 4 (ticket #93): a tooltip holds no price, formula or advice; at a confirmed
  // price it holds the exact token count only. A history sentence and a caption are not triggers.
  it.each([{ counted: 29 }, { counted: 30 }])('holds an exact token count and nothing else in every tooltip, at $counted counted breaks', ({ counted }) => {
    const tooltips = popovers(render(cardAt('end_turn', WORKING_NOW, gateOf(counted)), WORKING_NOW));

    expect({ any: tooltips.length > 0, other: tooltips.filter((text) => !/^\d[\d,]* tokens\.$/.test(text)) }).toEqual({ any: true, other: [] });
  });

  // Spec L1 Behaviour 2 (ticket #81) quotes "Reply by <T> to stay warm. After that the next message reads <the cost>
  // from scratch."; the cost is the one after expiry, $0.60. Each break count gives the same lead.
  it.each([{ counted: 29 }, { counted: 30 }])('leads a waiting, warm card with the reply time and the cost after it, at $counted counted breaks', ({ counted }) => {
    const card = cardAt('end_turn', WORKING_NOW, gateOf(counted));

    const text = said(render(card, WORKING_NOW));

    expect(text).toMatch(
      /reply by \d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\.?)? to stay warm\. after that the next message reads (?:(?! from scratch).)*\$0\.60(?!\d)(?:(?! from scratch).)* from scratch\./,
    );
  });

  // Spec L1 Behaviour 8 and 9: 30 or more counted breaks give the history sentence, fewer the caption.
  const lineRows: { counted: number; kind: 'sentence' | 'caption' }[] = [
    { counted: 29, kind: 'caption' },
    { counted: 30, kind: 'sentence' },
  ];

  it.each(lineRows)('shows the history $kind at $counted counted breaks', ({ counted, kind }) => {
    const card = cardAt('end_turn', WORKING_NOW, gateOf(counted));
    const line = historyLine(card, WORKING_NOW);
    if (line === null) throw new Error('a waiting, warm, priced card has no history line');

    const text = said(render(card, WORKING_NOW));

    expect({ kind: line.kind, shown: text.includes(said(`${line.before}${line.figure}${line.after}`)) }).toEqual({ kind, shown: true });
  });

  // Spec L1 Behaviour 10: the "calculator only" badge no longer exists. Popovers are read too.
  it.each([{ counted: 29 }, { counted: 30 }])('says calculator only nowhere at $counted counted breaks', ({ counted }) => {
    const card = cardAt('end_turn', WORKING_NOW, gateOf(counted));

    expect(textOf(render(card, WORKING_NOW))).not.toContain('calculator only');
  });
});

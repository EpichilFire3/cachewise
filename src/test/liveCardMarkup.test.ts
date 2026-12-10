import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type Gate, type LiveCard as Card } from '../core/live';
import { LiveCard } from '../ui/components/LiveCard';
import { humanPrompt, HOUR, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, NO_ADVICE, WAKE_1H } from './liveFixtures';
import { MIN, times } from './replayFixtures';

// Spec Behaviour 24, 25, 30, 33, 34: the card's state words, warmth countdown, pending notify with
// a cancel button, wake costs and recommendation. The clock the card ticks from is pinned to the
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

/** The text a reader sees: React's text-node comments dropped, tags as spaces, whitespace collapsed, lower case. */
function textOf(markup: string): string {
  return markup
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/** Hover texts: SVG <title> elements and title attributes. */
function hovers(markup: string): string[] {
  const elements = [...markup.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/g)].map((m) => m[1] ?? '');
  const attributes = [...markup.matchAll(/\stitle="([^"]*)"/g)].map((m) => m[1] ?? '');
  return [...elements, ...attributes];
}

const WORKING_NOW = T0 + 2 * MIN;

// 40 past away gaps, k of 10 minutes (ending before the 1-hour expiry) and the rest of 10 hours.
// Away for 2 minutes: k = 3 gives P = 0.075, at or above 0.1/1.9; k = 2 gives 0.05, below it.
function gateOf(advised: boolean, k: number): Gate {
  const history = [...times(k, 10 * MIN), ...times(40 - k, 10 * HOUR)];
  return { advised, history, closed: history.length };
}

describe('LiveCard markup', () => {
  const stateRows: { state: string; stop: string; now: number; phrase: string }[] = [
    { state: 'working', stop: 'tool_use', now: WORKING_NOW, phrase: 'agent working' },
    { state: 'waiting', stop: 'end_turn', now: WORKING_NOW, phrase: 'waiting for you' },
    { state: 'cold', stop: 'end_turn', now: T0 + 61 * MIN, phrase: 'cold since' },
  ];

  it.each(stateRows)('reads $phrase on a $state card', ({ stop, now, phrase }) => {
    const card = cardAt(stop, now);

    expect(textOf(render(card, now))).toContain(phrase);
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

  // Behaviour 25: output tokens are left out because they are unknown before the reply; the hover says so.
  it('says in a hover that output tokens are left out of the wake costs', () => {
    const card = cardAt('end_turn', WORKING_NOW);

    expect(hovers(render(card, WORKING_NOW)).some((h) => h.toLowerCase().includes('output'))).toBe(true);
  });

  // Behaviour 33 quotes "worth returning before <expiry time> (saves about $X)", X = the penalty.
  it('advises worth returning before the expiry time with the penalty as the saving', () => {
    const card = cardAt('end_turn', WORKING_NOW, gateOf(true, 3));

    const text = textOf(render(card, WORKING_NOW));

    expect({ advice: text.includes('worth returning before'), saving: text.includes('(saves about $0.57)') }).toEqual({
      advice: true,
      saving: true,
    });
  });

  // Behaviour 33 quotes "fine to let it cool (waking costs about $X)", X = the wake cost after expiry.
  it('advises fine to let it cool with the cold wake cost', () => {
    const card = cardAt('end_turn', WORKING_NOW, gateOf(true, 2));

    const text = textOf(render(card, WORKING_NOW));

    expect({ advice: text.includes('fine to let it cool'), cost: text.includes('(waking costs about $0.60)') }).toEqual({
      advice: true,
      cost: true,
    });
  });

  // Behaviour 34 quotes "calculator only".
  it('labels the numbers calculator only when the gate gives no advice', () => {
    const card = cardAt('end_turn', WORKING_NOW, gateOf(false, 3));

    expect(textOf(render(card, WORKING_NOW))).toContain('calculator only');
  });

  it('gives no advice when the gate gives no advice', () => {
    const card = cardAt('end_turn', WORKING_NOW, gateOf(false, 3));

    const text = textOf(render(card, WORKING_NOW));

    expect({ worth: text.includes('worth returning'), cool: text.includes('fine to let it cool') }).toEqual({ worth: false, cool: false });
  });
});

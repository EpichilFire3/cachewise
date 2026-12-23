import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, sumExposure, type LiveCard as Card } from '../core/live';
import type { ModelPrice } from '../core/pricing';
import { buildSession, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import type { LiveResponse } from '../server/liveRoutes';
import type { LiveSettings as Settings } from '../server/liveSettings';
import { LiveCard } from '../ui/components/LiveCard';
import { Live } from '../ui/screens/Live';
import { humanPrompt, jsonl, SEC, T0, type Usage } from './jsonl';
import { ctxAt, liveReq, liveSession, textOf, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded, withoutPopovers } from './screens';

// Spec Behaviour 19 to 22, Failure 27 and 28: the exposure of warm sessions on Live. The wording is that of
// spec e2-tokens-first, Behaviour 10 and Failure 26: the closing panel's line reads "Exposure: a tools or plugin change now
// would rewrite N tokens (about $X more at API prices)", then the count of warm sessions, over the cards that are
// not cold, N counting the priced cards; each such card reads "switching model here now: rewrites N tokens (about
// $X more)". A card's N is the last request's input, read and written tokens; $X is those tokens at the write price
// of the card's window less their read price. Price model-w (liveFixtures): $3 per million, 5m x1.25, 1h x2, read x0.1, verified.
//   100,000 tokens, 1h: 0.30 x (2 - 0.1) = $0.57.   200,000 tokens, 5m: 0.60 x (1.25 - 0.1) = $0.69.
// Price model-u below, unverified: $2 per million, 1h x2.1, read x0.1:
//   100,000 tokens, 1h: 0.20 x (2.1 - 0.1) = $0.40, band 0.8x to 1.25x = $0.32 to $0.50 (Behaviour 11).
// Ruling 1: whitespace before "," and ":" is dropped and money is read at two or four decimals.

afterEach(() => {
  vi.useRealTimers();
});

const UNVERIFIED_MODEL = 'model-u';
const UNPRICED_MODEL = 'model-none';

const UNVERIFIED_PRICE: ModelPrice = {
  inputPerM: 2,
  outputPerM: 10,
  write5mMult: 1.25,
  write1hMult: 2.1,
  readMult: 0.1,
  checked: '2026-11-30',
  verified: false,
};

/** Input total 2,000 + 180,000 + 18,000 = 200,000, written for 5 minutes; output is not part of it. */
const WIDE_5M: Usage = { input: 2_000, read: 180_000, write5m: 18_000, output: 5_000 };

const SNIPPET = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'true' }] }] } });
const SNIPPET_POWERSHELL = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'true', shell: 'powershell' }] }] } });

const STATUS_LINE_SNIPPET = JSON.stringify({ statusLine: { type: 'command', command: 'true' } });

const SETTINGS: Settings = {
  hookRoute: false,
  notifyOn: false,
  notifyBeforeMinutes: 10,
  notifyChannel: 'browser',
  rewriteAlerts: true,
  notifyOnSince: T0 - MIN,
};

/** A session whose one request, at `at`, stopped with `stop`. */
function sessionAt(id: string, at: number, usage: Usage, stop: string, model?: string): SessionView {
  return liveSession([humanPrompt(at - SEC), liveReq(`msg_${id}`, at, usage, stop, model)], id);
}

/** As sessionAt, priced from the unverified entry. */
function unverifiedAt(id: string, at: number): SessionView {
  const text = jsonl(humanPrompt(at - SEC), liveReq(`msg_${id}`, at, WAKE_1H, 'end_turn', UNVERIFIED_MODEL));
  return buildSession(id, 'proj-a', parseTranscript(text), [], { [UNVERIFIED_MODEL]: UNVERIFIED_PRICE }).view;
}

/** The live cards of the sessions at `now`, each transcript last changed a minute before. */
function cardsAt(views: SessionView[], now: number): Card[] {
  return buildLiveCards(views, Object.fromEntries(views.map((v) => [v.id, now - MIN])), ctxAt(now));
}

function cardOf(view: SessionView, now: number): Card {
  const [card] = cardsAt([view], now);
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

function liveResponse(cards: Card[], now: number): LiveResponse {
  return {
    logDir: '/logs',
    found: true,
    now,
    cards,
    justCold: [],
    settings: SETTINGS,
    receipts: { startedAt: T0, hook: null, statusLine: null, firstHookAt: null, firstStatusLineAt: null },
    hookSnippet: SNIPPET,
    hookSnippetPowerShell: SNIPPET_POWERSHELL,
    statusLineSnippet: STATUS_LINE_SNIPPET,
  };
}

/**
 * The text a reader sees before any popover opens (Behaviour 16, ticket #49: in Regular a figure's working
 * is in a popover, which is not part of the line), with whitespace before "," and ":" dropped (Ruling 1).
 */
function said(markup: string): string {
  return textOf(withoutPopovers(markup)).replace(/\s+([,:])/g, '$1');
}

function liveMarkup(cards: Card[], serverNow: number, tabNow: number = serverNow): string {
  return renderSeeded([[['live'], liveResponse(cards, serverNow)]], createElement(Live), tabNow);
}

function cardMarkup(card: Card, now: number): string {
  return renderSeeded([], createElement(LiveCard, { card }), now);
}

const SWITCH = 'switching model here now';
const LINE = 'a tools or plugin change now would rewrite';

function switchFigures(text: string): number {
  return text.split(SWITCH).length - 1;
}

/**
 * The markup of the closing panel from its heading on, lower case. It is the last panel of Live (spec L1
 * Behaviour 30, ticket #81), so it runs to the end of the screen, and it stands below every card.
 */
function closingPanel(markup: string): string {
  const lower = markup.toLowerCase();
  const start = lower.lastIndexOf('across your sessions');
  if (start < 0) throw new Error('Live has no panel headed "Across your sessions"');
  if (withoutPopovers(lower.slice(start)).includes(SWITCH)) throw new Error('the closing panel is not below the cards');
  return lower.slice(start);
}

/** The Live line's text: from its opening words to the end of the closing panel. */
function lineOf(markup: string): string {
  const text = said(closingPanel(markup));
  const start = text.indexOf(LINE);
  if (start < 0) throw new Error('the Live line is not in the closing panel');
  return text.slice(start);
}

// Two warm cards and one cold one, at NOW = T0 + 61 minutes. The cold card's 1-hour write was at T0.
const NOW = T0 + 61 * MIN;
const coldView = sessionAt('sess-cold', T0, WAKE_1H, 'end_turn');
const warm1hView = sessionAt('sess-1h', NOW - 2 * MIN, WAKE_1H, 'tool_use');
const warm5mView = sessionAt('sess-5m', NOW - 2 * MIN, WIDE_5M, 'end_turn');
const mixedCards = cardsAt([coldView, warm1hView, warm5mView], NOW);

// Every card waiting at CARD_NOW, two minutes after a write at T0.
const CARD_NOW = T0 + 2 * MIN;
const pricedView = sessionAt('sess-priced', T0, WAKE_1H, 'end_turn');
const unpricedCards = cardsAt(
  [pricedView, sessionAt('sess-none-a', T0, WAKE_1H, 'end_turn', UNPRICED_MODEL), sessionAt('sess-none-b', T0, WAKE_1H, 'end_turn', UNPRICED_MODEL)],
  CARD_NOW,
);

const allColdCards = cardsAt([sessionAt('sess-cold-a', T0, WAKE_1H, 'end_turn'), sessionAt('sess-cold-b', T0, WAKE_1H, 'end_turn')], NOW);

describe('LiveCard switch figure', () => {
  // Behaviour 20 and 21: 1,000 + 90,000 + 9,000 = 100,000 tokens (output left out), $0.57 on the 1-hour window.
  it('shows 100,000 tokens about $0.57 on a working card with a 1-hour window', () => {
    const card = cardOf(sessionAt('sess-1', T0, WAKE_1H, 'tool_use'), CARD_NOW);

    expect(said(cardMarkup(card, CARD_NOW))).toMatch(/switching model here now: rewrites 100,000 tokens \(about \$0\.57(?:00)? more\)/);
  });

  // Behaviour 21: the write price of the card's own window.
  it('shows 200,000 tokens about $0.69 on a waiting card with a 5-minute window', () => {
    const card = cardOf(sessionAt('sess-1', T0, WIDE_5M, 'end_turn'), CARD_NOW);

    expect(said(cardMarkup(card, CARD_NOW))).toMatch(/switching model here now: rewrites 200,000 tokens \(about \$0\.69(?:00)? more\)/);
  });

  // Behaviour 21: the band when the price entry is unverified.
  it('shows the band $0.32 to $0.50 on a card priced from an unverified entry', () => {
    const card = cardOf(unverifiedAt('sess-1', T0), CARD_NOW);

    expect(said(cardMarkup(card, CARD_NOW))).toMatch(/switching model here now: rewrites 100,000 tokens \(about (?:\$0\.32 to \$0\.50|\$0\.3200 to \$0\.5000) more\)/);
  });

  // Failure 27: tokens and "no price" instead of money, in the null-cost form of the plain statement.
  it('shows 100,000 tokens and no price on a card whose model has no price entry', () => {
    const card = cardOf(sessionAt('sess-1', T0, WAKE_1H, 'end_turn', UNPRICED_MODEL), CARD_NOW);

    expect(said(cardMarkup(card, CARD_NOW))).toContain('switching model here now: rewrites 100,000 tokens (no price for this model)');
  });

  // Failure 28: a cold card shows no switch figure.
  it('shows no switch figure on a cold card', () => {
    const card = cardOf(coldView, NOW);

    expect(said(cardMarkup(card, NOW))).not.toContain(SWITCH);
  });
});

describe('Live exposure line', () => {
  // AC1 and Behaviour 19: K = 2; N = 100,000 + 200,000; $X = 0.57 + 0.69. With the cold card: 400,000, 3, $1.83.
  it('counts the two warm sessions and sums their tokens and cost, leaving the cold card out', () => {
    const text = said(liveMarkup(mixedCards, NOW));

    expect(text).toMatch(
      /exposure: a tools or plugin change now would rewrite 300,000 tokens \(about \$1\.26(?:00)? more at api prices\)[^()]*?(?<![\d,.])2 warm sessions/,
    );
  });

  // AC1 and Behaviour 20: each card that is not cold shows the figure; the cold card does not.
  it('shows a switch figure on each of the two warm cards and none on the cold one', () => {
    const text = said(liveMarkup(mixedCards, NOW));

    expect(switchFigures(text)).toBe(2);
  });

  // Spec e2-tokens-first Failure 26: the statement covers the one priced card's 100,000 tokens, the sentence adds the
  // 2 x 100,000 with no price, and the count is of all three warm cards.
  it('sums the tokens of unpriced cards and prices only the priced card', () => {
    const line = lineOf(liveMarkup(unpricedCards, CARD_NOW));

    expect({
      priced: /^a tools or plugin change now would rewrite 100,000 tokens \(about \$0\.57(?:00)? more at api prices\)/.test(line),
      unpriced: line.includes('200,000 tokens with no price'),
      warm: /(?<![\d,.])3 warm sessions/.test(line),
    }).toEqual({ priced: true, unpriced: true, warm: true });
  });

  // Spec e2-tokens-first Failure 26 quotes ", and <N tokens> with no price": how much it could not price is said in tokens.
  it('says how many warm cards it could not price', () => {
    const line = lineOf(liveMarkup(unpricedCards, CARD_NOW));

    expect(line).toContain(', and 200,000 tokens with no price');
  });

  // Failure 28 quotes "no warm sessions".
  it('says no warm sessions when there are no cards', () => {
    const text = said(liveMarkup([], NOW));

    expect(text).toContain('no warm sessions');
  });

  it('says no warm sessions when every card is cold', () => {
    const text = said(liveMarkup(allColdCards, NOW));

    expect(text).toContain('no warm sessions');
  });

  it('shows no switch figure when every card is cold', () => {
    const text = said(liveMarkup(allColdCards, NOW));

    expect(switchFigures(text)).toBe(0);
  });

  it('does not say no warm sessions while a card is warm', () => {
    const text = said(liveMarkup(mixedCards, NOW));

    expect(text).not.toContain('no warm sessions');
  });

  // Ruling 4: built waiting at CARD_NOW, the card's 1-hour window ends at T0 + 60 minutes; the tab's clock reads T0 + 61.
  it("says no warm sessions once the only card has gone cold at the tab's clock", () => {
    const cards = cardsAt([pricedView], CARD_NOW);

    const text = said(liveMarkup(cards, CARD_NOW, T0 + 61 * MIN));

    expect(text).toContain('no warm sessions');
  });
});

describe('Exposure note', () => {
  // Behaviour 22, Ruling 5: the note's wording is not quoted; its stems are matched in text or hover.
  const STEMS = ['rewrit', 'deferred', 'mcp'];

  it('says on the Live line that the figure holds only on a rewrite and not for deferred MCP tools', () => {
    const panel = closingPanel(liveMarkup(mixedCards, NOW));

    expect(STEMS.filter((stem) => !panel.includes(stem))).toEqual([]);
  });

  it('says on the card figure that it holds only on a rewrite and not for deferred MCP tools', () => {
    const markup = cardMarkup(cardOf(sessionAt('sess-1', T0, WAKE_1H, 'tool_use'), CARD_NOW), CARD_NOW).toLowerCase();

    expect(STEMS.filter((stem) => !markup.includes(stem))).toEqual([]);
  });
});

describe('sumExposure', () => {
  it('sums the two warm cards and leaves the cold card out', () => {
    expect(sumExposure(mixedCards, NOW)).toEqual({
      warm: 2,
      tokens: 300_000,
      pricedTokens: 300_000,
      extra: { point: expect.closeTo(1.26, 9), low: expect.closeTo(1.26, 9), high: expect.closeTo(1.26, 9) },
      unpriced: 0,
    });
  });

  // Failure 27: their tokens are in `tokens`, their cost is not in `extra`.
  it('counts the warm cards with no price entry as unpriced and keeps their tokens', () => {
    expect(sumExposure(unpricedCards, CARD_NOW)).toEqual({
      warm: 3,
      tokens: 300_000,
      pricedTokens: 100_000,
      extra: { point: expect.closeTo(0.57, 9), low: expect.closeTo(0.57, 9), high: expect.closeTo(0.57, 9) },
      unpriced: 2,
    });
  });

  // Behaviour 21 and Ruling 3: 0.57 verified plus 0.40 unverified (0.32 to 0.50) = 0.97, 0.89 to 1.07.
  it('sums the band ends of an unverified card into the extra cost', () => {
    const cards = cardsAt([pricedView, unverifiedAt('sess-u', T0)], CARD_NOW);

    expect(sumExposure(cards, CARD_NOW).extra).toEqual({ point: expect.closeTo(0.97, 9), low: expect.closeTo(0.89, 9), high: expect.closeTo(1.07, 9) });
  });

  // Failure 28: with no cards, or every card cold, nothing is exposed.
  const emptyRows: { name: string; cards: Card[] }[] = [
    { name: 'no cards', cards: [] },
    { name: 'two cold cards', cards: allColdCards },
  ];

  it.each(emptyRows)('gives no warm cards, no tokens and no money for $name', ({ cards }) => {
    expect(sumExposure(cards, NOW)).toEqual({
      warm: 0,
      tokens: 0,
      pricedTokens: 0,
      extra: { point: expect.closeTo(0, 9), low: expect.closeTo(0, 9), high: expect.closeTo(0, 9) },
      unpriced: 0,
    });
  });
});

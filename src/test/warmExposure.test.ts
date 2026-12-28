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
import { costOfRow, tableHeaded } from './statementText';

// Behaviour 39 and 40 (ticket #98), Failure 27 and 28 and spec e2-tokens-first Failure 26: the closing panel's sentence
// reads "Changing tools or plugins now re-reads <T> tokens (<estimate>)." over the cards that are not cold, T counting
// the priced cards, its caveat under it and nowhere else; a Warm card's cost table has the row "Switch model now". The
// figures are in the format of spec ui-declutter Behaviour 2 and 3 (ticket #93). A card's T is the last request's input,
// read and written tokens; the estimate is those tokens at the write price of the card's window. No spec line gives the
// amount of the row "Switch model now", so its tokens alone are read. Price model-w (liveFixtures): $3 per million, 5m
// x1.25, 1h x2, read x0.1, verified.
//   100,000 tokens, 1h: 0.30 x 2 = $0.60.   200,000 tokens, 5m: 0.60 x 1.25 = $0.75.
// Price model-u below, unverified: $2 per million, 1h x2.1, read x0.1:
//   100,000 tokens, 1h: 0.20 x 2.1 = $0.42, band 0.8x to 1.25x = $0.336 to $0.525.
// Ruling 1: whitespace before "," ":" and "." is dropped.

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
 * is in a popover, which is not part of the line), with whitespace before "," ":" and "." dropped (Ruling 1).
 */
function said(markup: string): string {
  return textOf(withoutPopovers(markup)).replace(/\s+([,:.])/g, '$1');
}

function liveMarkup(cards: Card[], serverNow: number, tabNow: number = serverNow): string {
  return renderSeeded([[['live'], liveResponse(cards, serverNow)]], createElement(Live), tabNow);
}

function cardMarkup(card: Card, now: number): string {
  return renderSeeded([], createElement(LiveCard, { card }), now);
}

const SWITCH = 'switch model now';
const LINE = 'changing tools or plugins now re-reads';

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

/** The cells of the row "Switch model now" in the card's cost table. */
function switchRow(card: Card): string[] {
  const row = tableHeaded(cardMarkup(card, CARD_NOW), /^when$/).rows.find(([when]) => when === SWITCH);
  if (row === undefined) throw new Error('the cost table has no row "Switch model now"');
  return row;
}

describe('LiveCard switch row', () => {
  // 1,000 + 90,000 + 9,000 = 100,000 tokens and 2,000 + 180,000 + 18,000 = 200,000, output left out.
  const windows: { name: string; usage: Usage; tokens: RegExp }[] = [
    { name: '100K tokens on a card with a 1-hour window', usage: WAKE_1H, tokens: /^100k\b/ },
    { name: '200K tokens on a card with a 5-minute window', usage: WIDE_5M, tokens: /^200k\b/ },
  ];

  it.each(windows)('shows $name', ({ usage, tokens }) => {
    expect(switchRow(cardOf(sessionAt('sess-1', T0, usage, 'end_turn'), CARD_NOW))[1]).toMatch(tokens);
  });

  // Spec ui-declutter Behaviour 3: the point and no range, though the unverified entry's band is $0.336 to $0.525. Read on
  // the row "Reply after <HH:MM>", whose cost is the re-read (Behaviour 36).
  it('shows the point ~$0.42 of a late reply on a card priced from an unverified entry', () => {
    const table = tableHeaded(cardMarkup(cardOf(unverifiedAt('sess-1', T0), CARD_NOW), CARD_NOW), /^when$/);

    expect(costOfRow(table, 'reply after').cost).toBe('~$0.42');
  });

  // Failure 27, and spec ui-declutter Failure 4: "no price" and no dollar figure; what follows it is not quoted.
  it('shows 100K tokens and no price on a card whose model has no price entry', () => {
    const [, tokens, cost] = switchRow(cardOf(sessionAt('sess-1', T0, WAKE_1H, 'end_turn', UNPRICED_MODEL), CARD_NOW));

    expect({ tokens, cost }).toEqual({ tokens: expect.stringMatching(/^100k\b/), cost: expect.stringMatching(/^no price[^$]*$/) });
  });

  // Behaviour 39: "Working: none."
  it('shows no switch row on a working card', () => {
    const card = cardOf(sessionAt('sess-1', T0, WAKE_1H, 'tool_use'), CARD_NOW);

    expect(said(cardMarkup(card, CARD_NOW))).not.toContain(SWITCH);
  });

  // Behaviour 39: 'Cold: "Reply now" only.'
  it('shows no switch row on a cold card', () => {
    const card = cardOf(coldView, NOW);

    expect(said(cardMarkup(card, NOW))).not.toContain(SWITCH);
  });
});

describe('Live exposure line', () => {
  // Behaviour 40: T = 100,000 + 200,000; the estimate = 0.60 + 0.75. With the cold card: 400,000 and $1.95.
  it('sums the tokens and cost of the two sessions that are not cold, leaving the cold card out', () => {
    expect(lineOf(liveMarkup(mixedCards, NOW))).toMatch(/^changing tools or plugins now re-reads 300k tokens \(~\$1\.35\)\./);
  });

  // Behaviour 39: a Warm card has the row, a Working one and a Cold one do not.
  it('shows one switch row over a warm card, a working one and a cold one', () => {
    const text = said(liveMarkup(mixedCards, NOW));

    expect(switchFigures(text)).toBe(1);
  });

  // Spec e2-tokens-first Failure 26: the statement covers the one priced card's 100,000 tokens, and the sentence adds the
  // 2 x 100,000 with no price.
  it('sums the tokens of unpriced cards and prices only the priced card', () => {
    const line = lineOf(liveMarkup(unpricedCards, CARD_NOW));

    expect({ priced: line.startsWith(`${LINE} 100k tokens (~$0.60)`), unpriced: line.includes('200k tokens with no price') }).toEqual({ priced: true, unpriced: true });
  });

  // Spec e2-tokens-first Failure 26 quotes ", and <N tokens> with no price": how much it could not price is said in tokens.
  it('says how many warm cards it could not price', () => {
    const line = lineOf(liveMarkup(unpricedCards, CARD_NOW));

    expect(line).toContain(', and 200k tokens with no price');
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

  it('shows no switch row when every card is cold', () => {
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
  // Behaviour 40: "its caveat as one footnote line under that sentence, printed nowhere else on the screen". Its wording is
  // not quoted; it is told by the deferred MCP tools it is about (Ruling 5).
  it('stands under the sentence of the closing panel', () => {
    const line = lineOf(liveMarkup(mixedCards, NOW));

    expect(['deferred', 'mcp'].filter((stem) => !line.includes(stem))).toEqual([]);
  });

  it('is on the screen once, popovers read too', () => {
    expect(textOf(liveMarkup(mixedCards, NOW)).split('deferred').length - 1).toBe(1);
  });

  it('is not on a card', () => {
    const text = textOf(cardMarkup(cardOf(pricedView, CARD_NOW), CARD_NOW));

    expect(['deferred', 'mcp'].filter((stem) => text.includes(stem))).toEqual([]);
  });
});

describe('sumExposure', () => {
  it('sums the two warm cards and leaves the cold card out', () => {
    expect(sumExposure(mixedCards, NOW)).toEqual({
      warm: 2,
      tokens: 300_000,
      pricedTokens: 300_000,
      cost: { point: expect.closeTo(1.35, 9), low: expect.closeTo(1.35, 9), high: expect.closeTo(1.35, 9) },
      unpriced: 0,
    });
  });

  // Failure 27: their tokens are in `tokens`, their cost is not in `cost`.
  it('counts the warm cards with no price entry as unpriced and keeps their tokens', () => {
    expect(sumExposure(unpricedCards, CARD_NOW)).toEqual({
      warm: 3,
      tokens: 300_000,
      pricedTokens: 100_000,
      cost: { point: expect.closeTo(0.6, 9), low: expect.closeTo(0.6, 9), high: expect.closeTo(0.6, 9) },
      unpriced: 2,
    });
  });

  // Ruling 3: 0.60 verified plus 0.42 unverified (0.336 to 0.525) = 1.02, 0.936 to 1.125.
  it('sums the band ends of an unverified card into the cost', () => {
    const cards = cardsAt([pricedView, unverifiedAt('sess-u', T0)], CARD_NOW);

    expect(sumExposure(cards, CARD_NOW).cost).toEqual({ point: expect.closeTo(1.02, 9), low: expect.closeTo(0.936, 9), high: expect.closeTo(1.125, 9) });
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
      cost: { point: expect.closeTo(0, 9), low: expect.closeTo(0, 9), high: expect.closeTo(0, 9) },
      unpriced: 0,
    });
  });
});

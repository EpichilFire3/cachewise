import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HookReplay as Hook, HookRow } from '../core/hook';
import { replayHistory, type ReplayResult } from '../core/replay';
import type { PriceFile } from '../core/pricing';
import { buildSession, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import { routeFragment } from '../ui/lib/route';
import { HookLine } from '../ui/screens/HookReplay';
import { Replay } from '../ui/screens/Replay';
import { HOUR, jsonl, T0 } from './jsonl';
import { MIN, OPTION_NAMES, PREFIX, PRICE, PRICES, replay, REPLAY_MODEL, req, session } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';
import { said, tips } from './statementText';
import { withBreaks } from './timeAxisRig';
import { barsIn, costing, responseOf } from './verdictFixtures';

// Spec Behaviour 96, the options and what each costs and saves, read in the ranked bars by the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4),
// with ticket #93 Behaviour 2, 3, 5, 6 and 8 and spec e2-tokens-first Failure 26, on What-if and in the notify line. PRICE: $1 per million input, write 5m
// x1.25, write 1h x2, read x0.1, so a token count over a million is its dollar figure. Text is lower case
// (statementText.ts).

afterEach(() => {
  vi.useRealTimers();
});

const NOW = T0 + 3 * HOUR;

const screenOf = (result: ReplayResult): string => renderSeeded([[['replay'], responseOf(result)]], createElement(Replay), NOW);

const replayOf = (...sessions: SessionView[]): string => screenOf(replayHistory(sessions, PRICES));

/** One 5-minute write of 100,000: actual 0.125, everything on 1-hour 0.2, the same tokens written. */
const oneWrite = (): SessionView => session([req('msg_1', T0, { write5m: PREFIX })]);

/**
 * Two 5-minute writes of 1,200,000, 10 minutes apart. Actual 1.5 twice = 3.00, 2,400,000 written. Everything on 1-hour
 * 2.4 and a warm read 0.12 = 2.52, 1,200,000 written.
 */
const twoWrites = (): SessionView => session([req('msg_1', T0, { write5m: 1_200_000 }), req('msg_2', T0 + 10 * MIN, { write5m: 1_200_000 })]);

/** Two 5-minute writes of 50,000, 10 minutes apart, on a model with no price. */
const unpriced = (): SessionView =>
  session([requestLine('msg_u1', T0, { write5m: 50_000 }), requestLine('msg_u2', T0 + 10 * MIN, { write5m: 50_000 })], [], 'sess-2');

/** oneWrite() at an unverified price: every cost has a range, 0.8 to 1.25 of its point. */
function unverified(): ReplayResult {
  const prices: PriceFile = { [REPLAY_MODEL]: { ...PRICE, verified: false } };
  return replayHistory([buildSession('sess-1', 'proj-a', parseTranscript(jsonl(req('msg_1', T0, { write5m: PREFIX }))), [], prices).view], prices);
}

const EVERYTHING = OPTION_NAMES.all1h;

/** The everything option's bar. */
function everythingBar(markup: string): string {
  const bar = barsIn(markup).find((item) => said(item).startsWith(EVERYTHING));
  if (bar === undefined) throw new Error(`no bar is named ${EVERYTHING}`);
  return bar;
}

/** What its head line says it costs in all, and how that differs from what was paid. */
const totalOf = (markup: string): string => said(/<small\b[\s\S]*?<\/small>/.exec(everythingBar(markup))?.[0] ?? '');
const differenceOf = (markup: string): string => said(/<span class="num">[\s\S]*?(?=<\/div>)/.exec(everythingBar(markup))?.[0] ?? '');

// The bars are the whole comparison by the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4).
describe('the bars of the options', () => {
  it('has a bar for each option a person can turn on', () => {
    const bars = barsIn(replayOf(twoWrites())).map(said);

    expect(Object.values(OPTION_NAMES).filter((name) => !bars.some((bar) => bar.startsWith(name)))).toEqual([]);
  });

  const rows: { what: string; sessions: () => SessionView[]; cost: RegExp }[] = [
    { what: 'a history of priced requests', sessions: () => [twoWrites()], cost: /~\$2\.52 total/ },
    // The total prices the priced tokens: 0.2.
    { what: 'a history with unpriced requests', sessions: () => [oneWrite(), unpriced()], cost: /~\$0\.20 total/ },
  ];

  it.each(rows)('states an estimate with no token count for $what', ({ sessions, cost }) => {
    const total = totalOf(replayOf(...sessions()));

    expect({ cost: total, counted: /\d[\d.,]*[km]? tokens/.test(total) }).toEqual({ cost: expect.stringMatching(cost), counted: false });
  });
});

// The difference is read in the bar's head by the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4).
describe('the difference of a bar', () => {
  const rows: { what: string; view: () => SessionView; text: RegExp }[] = [
    // As many tokens written at a higher price. 0.2 - 0.125 = 0.075.
    { what: 'as many tokens at a higher price', view: oneWrite, text: /~\$0\.08 more/ },
    { what: 'fewer tokens at a lower price', view: twoWrites, text: /~\$0\.48 less/ },
  ];

  it.each(rows)('reads $text for $what', ({ view, text }) => {
    expect(differenceOf(replayOf(view()))).toMatch(text);
  });

  // The unpriced session has no dollars to add to either side, and the difference counts no tokens.
  it('is the same beside unpriced requests', () => {
    const text = differenceOf(replayOf(oneWrite(), unpriced()));

    expect({ text, counted: text.includes('tokens') }).toEqual({ text: expect.stringMatching(/~\$0\.08 more/), counted: false });
  });

  it('gives one dollar figure for an unverified price', () => {
    const text = differenceOf(screenOf(unverified()));

    expect({ point: text.includes('~$0.08 more'), figures: text.split('$').length - 1 }).toEqual({ point: true, figures: 1 });
  });

  // Behaviour 6: the bar's one popover is its total's. Everything on 1-hour writes 1,200,000 and reads them once.
  it('gives a bar one tooltip, its exact tokens, at a confirmed price', () => {
    expect(tips(everythingBar(replayOf(twoWrites())))).toEqual(['2,400,000 tokens.']);
  });

  // 100,000 written for an hour is 0.2, 0.16 to 0.25 at an unverified price.
  it("gives a bar one tooltip, its exact tokens and its cost's range, at an unverified price", () => {
    expect(tips(everythingBar(screenOf(unverified())))).toEqual(['100,000 tokens. $0.16 to $0.25.']);
  });
});

describe('the panels', () => {
  // Behaviour 56 and 59 quote the two headings.
  it.each([{ phrase: 'Which setting is cheapest?' }, { phrase: 'How long are your breaks?' }])('say "$phrase"', ({ phrase }) => {
    expect(said(screenOf(replay()))).toContain(phrase.toLowerCase());
  });

  // Ticket #93 Behaviour 8: the screen says "at API prices" once, in the line that links to the price table, so no panel does.
  it('leave "at API prices" to one line of the screen, which links to the price table', () => {
    const markup = screenOf(withBreaks(costing({ all1h: { cost: 86, written: 4_000_000 } })));
    const text = said(markup);
    const link = /<a\b[^>]*\shref="([^"]*)"[^>]*>(?:(?!<\/a>)[\s\S])*how costs are estimated/i.exec(markup)?.[1];

    expect({ mentions: text.split('at api prices').length - 1, line: text.includes('costs are estimates at api prices. how costs are estimated'), link }).toEqual({
      mentions: 1,
      line: true,
      link: expect.stringContaining(routeFragment({ name: 'settings', section: 'prices' })),
    });
  });
});

describe('notify before cold', () => {
  /** Near misses of 120,000 tokens, 80,812 of them priced, for $0.24 to $0.38; a ceiling all priced. */
  const ROW: HookRow = {
    minutes: 10,
    current: true,
    notifies: 123,
    perDay: 6,
    nearMisses: { count: 41, money: { point: 0.3, low: 0.24, high: 0.38 }, tokens: 120_000, pricedTokens: 80_812 },
    ceiling: { count: 72, money: { point: 45.93, low: 45.93, high: 45.93 }, tokens: 5_100_000, pricedTokens: 5_100_000 },
    backInTime: 38,
    neverResumed: 13,
  };
  const HOOK: Hook = { gaps: 200, unpricedGaps: 1, rows: [ROW], inputs: { prices: {}, days: 1 } };

  // Spec ui-declutter-and-cache-actions Behaviour 65: "About <n> alerts a day. Saves at most <T> tokens (<estimate>)." The
  // dollars price 80,812 of the tokens. Behaviour 65 does not say where the 39,188 with no price go.
  it('says at most before the priced tokens and their estimate on the Settings line', () => {
    const line = said(renderSeeded([], createElement(HookLine, { hook: HOOK }), NOW));

    expect(line).toMatch(/about 6(?:\.0)? alerts a day\. saves at most 81k tokens \(~\$0\.30\)/);
  });
});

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
import { said, tableHeaded, tips } from './statementText';
import { withBreaks } from './timeAxisRig';
import { costing, responseOf } from './verdictFixtures';

// Spec Behaviour 56, the table "(Setting, Tokens, Cost, vs you)" of the options, with ticket #93 Behaviour 2, 3, 5, 6
// and 8 and spec e2-tokens-first Failure 26, on What-if and in the notify line. PRICE: $1 per million input, write 5m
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

/** The cell of the everything option's row under the heading. */
function everythingCell(markup: string, heading: string): string {
  const table = tableHeaded(markup, /^vs you$/);
  const row = table.rows.find((cells) => (cells[0] ?? '').startsWith(EVERYTHING));
  if (row === undefined) throw new Error(`the table has no row ${EVERYTHING}`);
  return row[table.headings.indexOf(heading)] ?? '';
}

/** The markup of the everything option's row. */
function everythingRow(markup: string): string {
  const row = [...markup.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => m[0]).find((text) => said(text).startsWith(EVERYTHING) && text.includes('<td'));
  if (row === undefined) throw new Error(`no table row starts with ${EVERYTHING}`);
  return row;
}

describe('the table of options', () => {
  it('has the columns Setting, Tokens, Cost and vs you', () => {
    expect(tableHeaded(replayOf(twoWrites()), /^vs you$/).headings).toEqual(['setting', 'tokens', 'cost', 'vs you']);
  });

  it('has a row for each option a person can turn on', () => {
    const { rows } = tableHeaded(replayOf(twoWrites()), /^vs you$/);

    expect(Object.values(OPTION_NAMES).filter((name) => !rows.some((row) => (row[0] ?? '').startsWith(name)))).toEqual([]);
  });

  const rows: { what: string; sessions: () => SessionView[]; tokens: RegExp; cost: RegExp }[] = [
    { what: 'a history of priced requests', sessions: () => [twoWrites()], tokens: /(?<![\d.,])2\.4m\b/, cost: /~\$2\.52(?!\d)/ },
    // The tokens column counts all tokens, the cost cell prices the priced ones: 0.2.
    { what: 'a history with unpriced requests', sessions: () => [oneWrite(), unpriced()], tokens: /(?<![\d.,])200k\b/, cost: /~\$0\.20(?!\d)/ },
  ];

  it.each(rows)('states the tokens and then an estimate with no token count for $what', ({ sessions, tokens, cost }) => {
    const markup = replayOf(...sessions());
    const costCell = everythingCell(markup, 'cost');

    expect({ tokens: everythingCell(markup, 'tokens'), cost: costCell, counted: /\d[\d.,]*[km]? tokens/.test(costCell) }).toEqual({
      tokens: expect.stringMatching(tokens),
      cost: expect.stringMatching(cost),
      counted: false,
    });
  });
});

describe('vs you', () => {
  const rows: { what: string; view: () => SessionView; cell: RegExp }[] = [
    // As many tokens written at a higher price. 0.2 - 0.125 = 0.075.
    { what: 'as many tokens at a higher price', view: oneWrite, cell: /\+\$0\.08(?!\d)/ },
    { what: 'fewer tokens at a lower price', view: twoWrites, cell: /-\$0\.48(?!\d)/ },
  ];

  it.each(rows)('reads $cell for $what', ({ view, cell }) => {
    expect(everythingCell(replayOf(view()), 'vs you')).toMatch(cell);
  });

  // The unpriced session has no dollars to add to either side, and the cell counts no tokens.
  it('is the same beside unpriced requests', () => {
    const cell = everythingCell(replayOf(oneWrite(), unpriced()), 'vs you');

    expect({ cell, counted: cell.includes('tokens') }).toEqual({ cell: expect.stringMatching(/\+\$0\.08(?!\d)/), counted: false });
  });

  it('gives one dollar figure for an unverified price', () => {
    const cell = everythingCell(screenOf(unverified()), 'vs you');

    expect({ point: cell.includes('+$0.08'), figures: cell.split('$').length - 1 }).toEqual({ point: true, figures: 1 });
  });

  // Behaviour 6: the row's one tooltip is its Cost cell's. Everything on 1-hour writes 1,200,000 and reads them once.
  it('gives a row one tooltip, its exact tokens, at a confirmed price', () => {
    expect(tips(everythingRow(replayOf(twoWrites())))).toEqual(['2,400,000 tokens.']);
  });

  // 100,000 written for an hour is 0.2, 0.16 to 0.25 at an unverified price.
  it("gives a row one tooltip, its exact tokens and its cost's range, at an unverified price", () => {
    expect(tips(everythingRow(screenOf(unverified())))).toEqual(['100,000 tokens. $0.16 to $0.25.']);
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

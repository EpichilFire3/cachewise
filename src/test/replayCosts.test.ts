import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HookReplay as Hook, HookRow } from '../core/hook';
import { POLICY_LABELS, replayHistory, type PolicyId, type ReplayResult } from '../core/replay';
import type { PriceFile } from '../core/pricing';
import { buildSession, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import type { ReplayResponse } from '../server/app';
import { Icon, type IconName } from '../ui/components/Icon';
import { HookLine, HookReplay } from '../ui/screens/HookReplay';
import { Replay } from '../ui/screens/Replay';
import { HOUR, jsonl, T0 } from './jsonl';
import { chartsOf, MIN, nonBusyGaps, PREFIX, PRICE, PRICES, replay, REPLAY_MODEL, req, session } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';
import { COST_HEADING, costOfRow, said, tableHeaded, tips } from './statementText';
import { costing, sectionUnder } from './verdictFixtures';

// Spec e2-tokens-first Behaviour 3, 7, 8, 18 and 20 and Failure 26 on the Replay screen and in the notify line.
// PRICE: $1 per million input, write 5m x1.25, write 1h x2, read x0.1, so a token count over a million is its
// dollar figure. Replay has the default decimals, the notify-before-cold table and the notify line two. Text is
// lower case (statementText.ts).

afterEach(() => {
  vi.useRealTimers();
});

const NOW = T0 + 3 * HOUR;
const NO_HOOK: Hook = { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } };

function screenOf(result: ReplayResult): string {
  const response: ReplayResponse = { logDir: '/logs', found: true, replay: result, hook: NO_HOOK };
  return renderSeeded([[['replay'], response]], createElement(Replay), NOW);
}

const replayOf = (...sessions: SessionView[]): string => screenOf(replayHistory(sessions, PRICES));

/** One 5-minute write of 100,000: actual 0.125, all 1-hour 0.2, the same tokens written. */
const oneWrite = (): SessionView => session([req('msg_1', T0, { write5m: PREFIX })]);

/**
 * A 1-hour write of 100,000, read 12 minutes later. Actual 0.2 + 0.01 = 0.21, 100,000 written. All 5-minute
 * 0.125 twice = 0.25, 200,000 written. Fixed pings 0.125 + 2 x 0.01005 + 0.01 = 0.1551, 100,000 written, 400,020
 * tokens in all (tokenCounts.test.ts, keepWarmPolicies.test.ts).
 */
const twelveMinutes = (): SessionView => session([req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + 12 * MIN, { read: PREFIX })]);

/**
 * Two 5-minute writes of 1,200,000, 10 minutes apart. Actual 1.5 twice = 3.00, 2,400,000 written. All 1-hour 2.4
 * and a warm read 0.12 = 2.52, 1,200,000 written.
 */
const twoWrites = (): SessionView => session([req('msg_1', T0, { write5m: 1_200_000 }), req('msg_2', T0 + 10 * MIN, { write5m: 1_200_000 })]);

/** Two 5-minute writes of 50,000, 10 minutes apart, on a model with no price: all 1-hour would write the second one no more. */
const unpriced = (): SessionView =>
  session([requestLine('msg_u1', T0, { write5m: 50_000 }), requestLine('msg_u2', T0 + 10 * MIN, { write5m: 50_000 })], [], 'sess-2');

const totalsOf = (markup: string): ReturnType<typeof tableHeaded> => tableHeaded(markup, /against actual/);

const labelOf = (id: PolicyId): string => POLICY_LABELS[id].toLowerCase();

/** The Against actual cell of the policy's row. */
function againstActual(markup: string, id: PolicyId): string {
  const table = totalsOf(markup);
  const at = table.headings.findIndex((heading) => heading.includes('against actual'));
  const row = table.rows.find((cells) => (cells[0] ?? '').startsWith(labelOf(id)));
  if (row === undefined) throw new Error(`the totals have no row ${labelOf(id)}`);
  return row[at] ?? '';
}

/** The markup of the policy's row. */
function rowMarkup(markup: string, id: PolicyId): string {
  const row = [...markup.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => m[0]).find((text) => said(text).startsWith(labelOf(id)));
  if (row === undefined) throw new Error(`no table row starts with ${labelOf(id)}`);
  return row;
}

/** The drawing of an icon, as colourCueShapes.test.ts reads one. */
function shapeOf(name: IconName): string {
  return /<svg\b[^>]*>([\s\S]*?)<\/svg>/.exec(renderToStaticMarkup(createElement(Icon, { name, label: 'reference' })))?.[1] ?? '';
}

describe('Replay totals', () => {
  it('puts Tokens, Cost at API prices and Against actual side by side', () => {
    const { headings } = totalsOf(replayOf(twelveMinutes()));
    const at = headings.findIndex((heading) => COST_HEADING.test(heading));

    expect(headings.slice(at - 1, at + 2)).toEqual([
      expect.stringContaining('tokens'),
      expect.stringContaining('cost at api prices'),
      expect.stringContaining('against actual'),
    ]);
  });

  const rows: { what: string; sessions: () => SessionView[]; id: PolicyId; tokens: string; cost: string }[] = [
    { what: 'the actual row', sessions: () => [twelveMinutes()], id: 'actual', tokens: '200,000', cost: '200.0k tokens, $0.2100' },
    { what: 'a policy with pings', sessions: () => [twelveMinutes()], id: 'fixedPings', tokens: '400,020', cost: '400.0k tokens, $0.1551' },
    // Failure 26: the tokens column counts all tokens, the cost cell the priced ones.
    { what: 'a history with unpriced requests', sessions: () => [oneWrite(), unpriced()], id: 'actual', tokens: '200,000', cost: '100.0k tokens, $0.1250' },
  ];

  it.each(rows)('states both figures in the cost cell of $what', ({ sessions, id, tokens, cost }) => {
    const cells = costOfRow(totalsOf(replayOf(...sessions())), labelOf(id));

    expect(cells).toEqual({ before: expect.stringContaining(tokens), cost: expect.stringContaining(cost) });
  });
});

describe('Against actual', () => {
  const rows: { what: string; view: () => SessionView; id: PolicyId; cell: RegExp }[] = [
    // Behaviour 18's own example: as many tokens written at a higher price. 0.2 - 0.125 = 0.075.
    { what: 'as many tokens at a higher price', view: oneWrite, id: 'all1h', cell: /(?<![\d.,])0 tokens written, \+\$0\.0750(?!\d)/ },
    { what: 'as many tokens at a lower price', view: twelveMinutes, id: 'fixedPings', cell: /(?<![\d.,])0 tokens written, -\$0\.0549(?!\d)/ },
    { what: 'more tokens at a higher price', view: twelveMinutes, id: 'all5m', cell: /\+100\.0k tokens written, \+\$0\.0400(?!\d)/ },
    { what: 'fewer tokens at a lower price', view: twoWrites, id: 'all1h', cell: /-1\.2m tokens written, -\$0\.4800(?!\d)/ },
  ];

  it.each(rows)('reads $cell for $what', ({ view, id, cell }) => {
    expect(againstActual(replayOf(view()), id)).toMatch(cell);
  });

  // Counted in, the unpriced session would make it 50,000 fewer.
  it('leaves the unpriced requests out of the tokens written', () => {
    expect(againstActual(replayOf(oneWrite(), unpriced()), 'all1h')).toMatch(/(?<![\d.,])0 tokens written, \+\$0\.0750(?!\d)/);
  });

  it('gives one dollar figure for an unverified price', () => {
    const prices: PriceFile = { [REPLAY_MODEL]: { ...PRICE, verified: false } };
    const view = buildSession('sess-1', 'proj-a', parseTranscript(jsonl(req('msg_1', T0, { write5m: PREFIX }))), [], prices).view;

    const cell = againstActual(screenOf(replayHistory([view], prices)), 'all1h');

    expect({ point: cell.includes('+$0.0750'), figures: cell.split('$').length - 1 }).toEqual({ point: true, figures: 1 });
  });

  // Both rows write 0 tokens more than actual, so only the dollars can set the icon.
  const icons: { sign: string; view: () => SessionView; id: PolicyId; icon: IconName; other: IconName }[] = [
    { sign: 'more', view: oneWrite, id: 'all1h', icon: 'arrow-up', other: 'arrow-down' },
    { sign: 'less', view: twelveMinutes, id: 'fixedPings', icon: 'arrow-down', other: 'arrow-up' },
  ];

  it.each(icons)('draws the $icon when no token more is written and the dollars are $sign', ({ view, id, icon, other }) => {
    const row = rowMarkup(replayOf(view()), id);

    expect({ shape: shapeOf(icon) !== '', own: row.includes(shapeOf(icon)), other: row.includes(shapeOf(other)) }).toEqual({
      shape: true,
      own: true,
      other: false,
    });
  });

  it("gives each side's tokens written and dollars in a popover", () => {
    const figures = [/2,400,000|2\.4m/, /\$3\.00/, /1,200,000|1\.2m/, /\$2\.52/];

    const missing = tips(replayOf(twoWrites())).map((tip) => figures.filter((figure) => !figure.test(tip)).length);

    expect(missing).toContain(0);
  });
});

describe('chart panels', () => {
  // Behaviour 7 quotes the first phrase; ticket #71 Behaviour 22 and 23 quote the headings of the last chart;
  // the middle phrase is the heading of the panel that replaced the break-even panel (ticket #72, whose
  // Behaviour 15 line sits under its strip). Forty away gaps, so the next-ping chart is drawn.
  const phrases = [{ phrase: 'When did the difference build up?' }, { phrase: 'What should I do for a gap this long?' }, { phrase: 'How long were pings worth sending?' }];

  it.each(phrases)('says "$phrase"', ({ phrase }) => {
    const text = said(screenOf({ ...replay(), charts: chartsOf(nonBusyGaps()).charts }));

    expect(text).toContain(phrase.toLowerCase());
  });

  // Behaviour 7: a chart panel says "at API prices" once, in its heading or the sentence above the chart, before or
  // with its first dollar figure. The three question headings do not say it, so their text must (ticket #84). A
  // section ends at the next heading, so the bars' panel is read without its Totals table, whose cost heading says
  // it for the table (Behaviour 8). Smart keep-warm cheapest and forty away gaps, so every chart is drawn.
  it.each(['Which policy is cheapest?', 'What should I do for a gap this long?', 'How long were pings worth sending?'])(
    'says "at API prices" once under "%s", before or with its first dollar figure',
    (heading) => {
      const result = { ...costing({ smartKeepWarm: { cost: 86, written: 4_000_000, pings: 5 } }), charts: chartsOf(nonBusyGaps()).charts };

      expect(apiPricesIn(said(sectionUnder(screenOf(result), heading.toLowerCase())))).toEqual({ mentions: 1, isWithFirstFigure: true });
    },
  );
});

/** How often a text says "at API prices", and whether it says it before its first dollar figure or inside the cost statement that holds it. */
function apiPricesIn(text: string): { mentions: number; isWithFirstFigure: boolean } {
  const phrase = 'at api prices';
  const at = text.indexOf(phrase);
  const figure = text.indexOf('$');
  const open = text.lastIndexOf('(', figure);
  const isInStatement = figure !== -1 && open > text.lastIndexOf(')', figure) && at > open && at < text.indexOf(')', figure);
  return { mentions: text.split(phrase).length - 1, isWithFirstFigure: at !== -1 && (figure === -1 || at < figure || isInStatement) };
}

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

  const table = (): ReturnType<typeof tableHeaded> => tableHeaded(renderSeeded([], createElement(HookReplay, { hook: HOOK }), NOW), /near miss/);

  // Spec e4 Behaviour 21: "The table below keeps every row and every figure. Near misses and the ceiling each
  // take one cell holding count, tokens and cost."
  it('gives the near misses and the ceiling one column each, with no Tokens or Cost column apart', () => {
    const { headings } = table();

    expect({
      nearMisses: headings.filter((heading) => /near miss/.test(heading)).length,
      ceiling: headings.filter((heading) => /ceiling/.test(heading)).length,
      apart: headings.filter((heading) => /^(?:tokens|cost at api prices)\b/.test(heading)),
    }).toEqual({ nearMisses: 1, ceiling: 1, apart: [] });
  });

  it('states count, tokens and cost of the near misses and of the ceiling in one cell each', () => {
    const { headings, rows } = table();
    const row = rows.find((cells) => /^10\b/.test(cells[0] ?? '')) ?? [];
    const under = (heading: RegExp): string => row[headings.findIndex((h) => heading.test(h))] ?? '';

    expect(under(/near miss/)).toMatch(/^41\b.*(?<![\d.,])(?:120,000|120\.0k)(?![\d.,]*\d).*(?<![\d.,])80\.8k tokens, \$0\.24 to \$0\.38 more/);
    expect(under(/ceiling/)).toMatch(/^72\b.*(?<![\d.,])5\.1m tokens, \$45\.93 more/);
  });

  // Behaviour 20 with Failure 26: 120,000 - 80,812 = 39,188 tokens have no price.
  it('says at most before a range and adds the tokens with no price on the Settings line', () => {
    const line = said(renderSeeded([], createElement(HookLine, { hook: HOOK }), NOW));

    expect(line).toContain(
      'near misses at most 80,812 tokens (about $0.24 to $0.38 more at api prices), and 39,188 tokens with no price, ceiling 5,100,000 tokens (about $45.93 more)',
    );
  });
});

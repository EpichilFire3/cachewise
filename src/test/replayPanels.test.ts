import { QueryClient, QueryClientProvider, type QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import type { ReplayResponse } from '../server/app';
import { Replay } from '../ui/screens/Replay';
import { T0 } from './jsonl';
import { OPTION_NAMES, session } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { attrOf, elementAt, elementOf, firstOpenTag } from './theme';
import { withBreaks } from './timeAxisRig';
import { costing, replayed, responseOf, twoWrites, unpricedWrites } from './verdictFixtures';

// Spec Behaviour 54 to 56 and 59, with spec e4 Failure 37, 40 and 41: what What-if holds, and in what order, with an
// option that wins, with none, with no price, and with nothing loaded. Text is lower case (statementText.ts).

afterEach(() => {
  vi.useRealTimers();
});

const BARS = 'which setting is cheapest?';
const BREAKS = 'how long are your breaks?';
const DISCLOSURE = 'show the comparison';
const NOTHING = 'nothing to change: no other setting saves over 2%.';
/** The line under the bars, which are the comparison by the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4). */
const COMPARISON = 'bars show the saving against what you did.';

const seeded = (data: [QueryKey, unknown][]): string => renderSeeded(data, createElement(Replay), NOW);
const screenOf = (result: ReplayResult): string => seeded([[['replay'], responseOf(result)]]);

const won = (): ReplayResult => withBreaks(costing({ all1h: { cost: 90, written: 4_000_000 } }));
const level = (): ReplayResult => withBreaks(costing({ all1h: { cost: 99, written: 4_900_000 } }));

/** The panels of the screen, in order. */
function panelsOf(markup: string): string[] {
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].filter((m) => elementOf(m[0]).classes.includes('panel')).map((m) => elementAt(markup, m.index ?? 0));
}

/** The disclosures of the screen, outermost and nested. */
const disclosuresOf = (markup: string): string[] => [...markup.matchAll(/<details\b/g)].map((m) => elementAt(markup, m.index ?? 0));

/** The screen as it reads with its disclosures taken out. */
const outsideDisclosures = (markup: string): string => said(markup.replace(/<details\b[\s\S]*?<\/details>/g, ''));

describe('a history with an option that wins', () => {
  it('opens the first panel with the sentence', () => {
    expect(said(panelsOf(screenOf(won()))[0] ?? '')).toContain(`${OPTION_NAMES.all1h} would have saved ~$10 (10%) over your 40 breaks in 3 sessions.`);
  });

  it('shows the sentence and its setting, then the comparison and the breaks, neither behind a disclosure', () => {
    const open = outsideDisclosures(screenOf(won()));

    const places = ['would have saved', 'how to turn on', BARS, BREAKS].map((part) => open.indexOf(part));
    expect({ shown: places.every((at) => at >= 0), opensFirst: places[0] === Math.min(...places), setting: (places[1] ?? 0) < (places[2] ?? 0) }).toEqual({ shown: true, opensFirst: true, setting: true });
    expect(open).toContain(COMPARISON);
  });
});

// Behaviour 55: "one card, "Nothing to change: no other setting saves over 2%.", and the comparison (item 56) is inside
// a closed disclosure "Show the comparison"".
describe('a history with no option that wins', () => {
  it('says in the first panel that there is nothing to change', () => {
    const screen = screenOf(level());

    expect({ first: said(panelsOf(screen)[0] ?? '').includes(NOTHING), times: said(screen).split(NOTHING).length - 1 }).toEqual({ first: true, times: 1 });
  });

  it('puts the comparison inside a closed disclosure', () => {
    const screen = screenOf(level());
    const holding = disclosuresOf(screen).filter((details) => said(/<summary\b[\s\S]*?<\/summary>/.exec(details)?.[0] ?? '').includes(DISCLOSURE));

    expect(holding.map((details) => ({ open: attrOf(firstOpenTag(details), 'open') !== undefined, bars: said(details).includes(COMPARISON), options: Object.values(OPTION_NAMES).filter((name) => !said(details).includes(name)) }))).toEqual([
      { open: false, bars: true, options: [] },
    ]);
    expect(outsideDisclosures(screen)).not.toContain(COMPARISON);
  });

  it('keeps the breaks outside the disclosure', () => {
    expect(outsideDisclosures(screenOf(level()))).toContain(BREAKS);
  });
});

describe('requests with no price beside priced ones', () => {
  it('are still counted in a note', () => {
    expect(said(screenOf(replayed(twoWrites(), unpricedWrites())))).toMatch(/\b2\b[^.]*\bno price\b/);
  });

  // Failure 40: "Counts of one read in the singular". One request on a model with no price.
  it('read one in the singular in that note', () => {
    const one = session([requestLine('msg_u1', T0, { write5m: 50_000 })], [], 'sess-2');

    const text = said(screenOf(replayed(twoWrites(), one)));

    expect({ note: /(?<![\d.,$])1(?![\d,]|\.\d)[^.]*\bno price\b/.test(text), plural: /(?<![\d.,$])1 (?:gaps|breaks|sessions|notifications|returns|requests|models)\b/.exec(text)?.[0] }).toEqual({
      note: true,
      plural: undefined,
    });
  });
});

describe('with no history to replay', () => {
  /** The screen after its query failed with no answer. */
  async function failed(): Promise<string> {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
    await client.prefetchQuery({ queryKey: ['replay'], queryFn: () => Promise.reject(new Error('no answer')) });
    return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Replay)));
  }
  const noLogs: ReplayResponse = { ...responseOf(replayed()), found: false };

  const states: { state: string; markup: () => Promise<string> }[] = [
    { state: 'while it loads', markup: async () => seeded([]) },
    { state: 'after a failed request', markup: failed },
    { state: 'with no logs', markup: async () => seeded([[['replay'], noLogs]]) },
  ];

  it.each(states)('shows no opening sentence, no comparison and no breaks $state', async ({ markup }) => {
    const text = said(await markup());

    expect({ drawn: text.length > 0, shown: [BARS, BREAKS, DISCLOSURE, NOTHING, 'would have saved'].filter((phrase) => text.includes(phrase)) }).toEqual({ drawn: true, shown: [] });
  });
});

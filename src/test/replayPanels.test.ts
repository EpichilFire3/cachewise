import { QueryClient, QueryClientProvider, type QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { policyChoices, replayVerdict, settingChoices } from '../core/verdict';
import type { ReplayResponse } from '../server/app';
import { Replay } from '../ui/screens/Replay';
import { T0 } from './jsonl';
import { chartsOf, nonBusyGaps, session } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { elementAt, elementOf } from './theme';
import { costing, NAMES, replayed, responseOf, sectionUnder, twoWrites, unpricedWrites, type ChoiceId } from './verdictFixtures';

// Spec e4 Behaviour 1, 6, 8, 9 and 24, Failure 37, 38, 41 and 42: what the Replay screen holds, and in what
// order, with prices, with none, and with nothing loaded. Text is lower case (statementText.ts).

afterEach(() => {
  vi.useRealTimers();
});

const BARS = 'which policy is cheapest?';
const BUILD_UP = 'when did the difference build up?';
const PINGS = 'how long were pings worth sending?';

const seeded = (data: [QueryKey, unknown][]): string => renderSeeded(data, createElement(Replay), NOW);
const screenOf = (result: ReplayResult): string => seeded([[['replay'], responseOf(result)]]);

/** Smart keep-warm cheapest, and enough breaks for the next-ping chart. */
const priced = (): ReplayResult => ({
  ...costing({ smartKeepWarm: { cost: 86, written: 4_000_000, pings: 5 } }),
  charts: chartsOf(nonBusyGaps()).charts,
});

/** The panels of the screen, in order. */
function panelsOf(markup: string): string[] {
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].filter((m) => elementOf(m[0]).classes.includes('panel')).map((m) => elementAt(markup, m.index ?? 0));
}

describe('a priced history', () => {
  // No sentence and no figure comes before the verdict; a panel's own title may.
  it('opens the first panel with the verdict', () => {
    const [first] = panelsOf(screenOf(priced()));

    // The count's own point, in 1.0M, ends no sentence.
    expect(said(first ?? '').split(/\.(?!\d)|\$/)[0]).toContain(`${NAMES.smartKeepWarm} would have been cheapest over your 40 breaks in 3 sessions: wrote 1.0m fewer tokens`);
  });

  it('shows the verdict, the bars, the no-caching sentence, the Totals and the two secondary charts in that order, none behind a disclosure', () => {
    const open = said(screenOf(priced()).replace(/<details\b[\s\S]*?<\/details>/g, ''));

    expect(open).toMatch(
      /would have been cheapest over your[\s\S]*which policy is cheapest\?[\s\S]*no caching[\s\S]*against actual[\s\S]*when did the difference build up\?[\s\S]*how long were pings worth sending\?/,
    );
  });

  it('keeps the Totals table in the panel of the bars', () => {
    const panel = panelsOf(screenOf(priced())).map(said).find((text) => text.includes(BARS));

    expect(panel).toContain('against actual');
  });
});

describe('the first line under "Which policy is cheapest?"', () => {
  // Spec e4 Solution and Verification: every Replay section opens with one sentence that answers its heading, and
  // reading only those answers it (ticket #84). It agrees with the verdict: it names the verdict's choices and no
  // other, save the cache windows the verdict names after a ping policy (Behaviour 3, 4). Actual costs $100.
  const cases: { history: string; result: () => ReplayResult }[] = [
    { history: 'one choice that can be set is cheapest', result: () => costing({ all1h: { cost: 90, written: 4_000_000 } }) },
    { history: 'two choices that can be set tie as cheapest', result: () => costing({ all1h: { cost: 90, written: 4_000_000 }, mainOn1h: { cost: 91, written: 4_200_000 } }) },
    { history: 'a ping policy is cheapest and no cache window beats actual', result: () => costing({ smartKeepWarm: { cost: 86, written: 4_000_000, pings: 5 } }) },
    {
      history: 'a ping policy is cheapest and a cache window beats actual',
      result: () => costing({ smartKeepWarm: { cost: 80, written: 4_000_000, pings: 5 }, all1h: { cost: 95, written: 4_500_000 } }),
    },
    { history: 'a ping policy is as cheap as any, tied with a window that saves 1%', result: () => costing({ fixedPings: { cost: 97.5, written: 4_900_000, pings: 3 }, all1h: { cost: 99, written: 4_950_000 } }) },
    { history: 'no choice beats actual', result: () => costing({}) },
  ];

  /** The choices a text names, longest name first, so that one name inside another is not read twice. */
  function namedIn(text: string): string[] {
    let rest = text;
    const found: string[] = [];
    for (const name of Object.values(NAMES).sort((a, b) => b.length - a.length)) {
      if (!rest.includes(name)) continue;
      found.push(name);
      rest = rest.split(name).join(' ');
    }
    return found.sort();
  }

  it.each(cases)('is a sentence that names what the verdict names when $history', ({ result }) => {
    const replay = result();
    const actual = replay.policies.find((p) => p.id === 'actual');
    if (actual === undefined) throw new Error('the replay has no actual');
    const verdict = replayVerdict([...policyChoices(replay), ...settingChoices(replay)], actual.total);
    const nameOf = (c: { id: string }): string => NAMES[c.id as ChoiceId];
    const windows = new Set((verdict.windows ?? []).map(nameOf));
    const body = sectionUnder(screenOf(replay), BARS).trimStart();
    const first = said(/^<p\b[\s\S]*?<\/p>/.exec(body)?.[0] ?? '');

    expect({ opensWithSentence: /^[a-z].*\.$/.test(first), named: namedIn(first).filter((name) => !windows.has(name)) }).toEqual({
      opensWithSentence: true,
      named: verdict.named.map(nameOf).sort(),
    });
  });
});

describe('a history with no priced request', () => {
  const markup = (): string => screenOf(replayed(unpricedWrites()));

  it('says in the first panel that there is nothing priced to compare yet', () => {
    expect(said(panelsOf(markup())[0] ?? '')).toMatch(/(?:no priced request|nothing priced) to compare yet/);
  });

  it('puts a sentence in place of the bars', () => {
    const section = sectionUnder(markup(), BARS);

    expect(said(section.split('<table')[0] ?? '')).toMatch(/[a-z][^.]*\./);
    expect(said(section)).not.toContain('which cachewise does not send');
  });

  it.each([{ heading: BUILD_UP }, { heading: PINGS }])('puts one sentence in place of the chart under "$heading"', ({ heading }) => {
    const section = sectionUnder(markup(), heading);

    expect({ sentence: said(section), drawing: section.includes('<svg') }).toEqual({ sentence: expect.stringMatching(/^[^.?!]+\.$/), drawing: false });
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

    // The note is the sentence that counts requests before "no price" (the no-caching sentence counts tokens, not requests).
    expect({ note: /(?<![\d.,$])1(?![\d,]|\.\d)[^.]*\bno price\b/.test(text), plural: /(?<![\d.,$])1 (?:gaps|breaks|sessions|notifications|returns|requests|models)\b/.exec(text)?.[0] }).toEqual({
      note: true,
      plural: undefined,
    });
  });
});

describe('the pings section', () => {
  const rows: { breaks: number; drawn: boolean }[] = [
    { breaks: 29, drawn: false },
    { breaks: 30, drawn: true },
  ];

  // Failure 42: today's explanation stands in place of the chart and its sentence.
  it.each(rows)('holds its chart and sentence with $breaks non-busy breaks: $drawn', ({ breaks, drawn }) => {
    const section = sectionUnder(screenOf({ ...priced(), charts: chartsOf(nonBusyGaps().slice(0, breaks)).charts }), PINGS);

    expect({ words: /[a-z]/.test(said(section)), chart: section.includes('<svg'), sentence: said(section).includes('cachewise does not send pings') }).toEqual({ words: true, chart: drawn, sentence: drawn });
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

  it.each(states)('shows no verdict and no bars $state', async ({ markup }) => {
    const text = said(await markup());

    expect({ drawn: text.length > 0, shown: [BARS, 'to compare yet', 'would have been', 'tie as cheapest', 'as cheap as any'].filter((phrase) => text.includes(phrase)) }).toEqual({ drawn: true, shown: [] });
  });
});

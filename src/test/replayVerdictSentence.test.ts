import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { ReplayVerdict } from '../ui/screens/ReplaySentences';
import { beyondFigure, hoverWorking, inMode, triggersIn, workingsIn } from './chartTipsRig';
import { settle } from './detailsRig';
import { listsIn, restoreStorage } from './displayModeRig';
import { focusOnto } from './fakePage';
import { awaySession, chartsOf, MIN, nonBusyGaps } from './replayFixtures';
import { said, tips } from './statementText';
import { costing, NAMES, replayed, twoWrites, unpricedWrites } from './verdictFixtures';

// Spec e4 Behaviour 1 to 5, 34 and 47, Failure 38 to 41: the words of the Replay verdict, its figures as ticket #93
// Behaviour 2, 3, 6 and 10 give them. In a costing() history actual costs $100 ($80 to $125) and writes 5,000,000
// tokens, over 40 breaks in 3 sessions; text is lower case.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const verdictOf = (result: ReplayResult): string => said(renderToStaticMarkup(createElement(ReplayVerdict, { replay: result })));

// Behaviour 47: what a ping is "stands directly after the sentence that cachewise does not send pings".
const PINGS_SENTENCE =
  'cachewise does not send pings; this is what they would have done. a ping is a tiny request sent while you are away, only to keep the cache from running out.';
const NO_WINDOW = 'no cache window you can set would have saved more than 2%.';

describe('the verdict reads', () => {
  const cases: { what: string; result: () => ReplayResult; reads: string }[] = [
    {
      what: 'a ping policy as the winner, then the pings sentence and the windows sentence',
      result: () => costing({ smartKeepWarm: { cost: 86, written: 4_000_000, pings: 5 }, all1h: { cost: 99, written: 4_900_000 } }),
      reads: `${NAMES.smartKeepWarm} would have been cheapest over your 40 breaks in 3 sessions: wrote 1.0m fewer tokens to the cache (~$14 less) than what you did. ${PINGS_SENTENCE} ${NO_WINDOW}`,
    },
    {
      what: 'what was done as cheap as any other policy',
      result: () => costing({ all1h: { cost: 99, written: 4_900_000 } }),
      reads: 'what you did was as cheap as any other policy over your 40 breaks in 3 sessions: none would have saved more than 2%.',
    },
    {
      what: 'the one window of a tie with a cheaper ping policy',
      result: () => costing({ fixedPings: { cost: 90, written: 4_000_000, pings: 5 }, all1h: { cost: 91, written: 4_500_000 } }),
      reads: `${NAMES.all1h} would have been as cheap as any policy over your 40 breaks in 3 sessions: wrote 500k fewer tokens to the cache (~$9.00 less) than what you did.`,
    },
    {
      what: 'both names of a tie, with the difference of the cheapest',
      result: () => costing({ all1h: { cost: 90, written: 4_000_000 }, mainOn1h: { cost: 91, written: 4_500_000 } }),
      reads: `${NAMES.all1h} and ${NAMES.mainOn1h} tie as cheapest over your 40 breaks in 3 sessions: wrote 1.0m fewer tokens to the cache (~$10 less) than what you did.`,
    },
    {
      what: 'the cheapest window after a ping policy',
      result: () => costing({ smartKeepWarm: { cost: 80, written: 3_000_000, pings: 5 }, all1h: { cost: 90, written: 4_000_000 } }),
      reads: `${NAMES.smartKeepWarm} would have been cheapest over your 40 breaks in 3 sessions: wrote 2.0m fewer tokens to the cache (~$20 less) than what you did. ${PINGS_SENTENCE} of the cache windows you can set, ${NAMES.all1h} was cheapest: wrote 1.0m fewer tokens to the cache (~$10 less) than what you did.`,
    },
    {
      // Failure 41: counted in, the session with no price would change the tokens. 3.00 - 1.8601 = 1.1399; 3.00 - 2.52 = 0.48.
      what: 'two tied windows after a ping policy, over a history with no break and a session with no price',
      result: () => replayed(twoWrites(), unpricedWrites()),
      reads: `${NAMES.fixedPings} would have been cheapest with no breaks yet in 2 sessions: wrote 1.2m fewer tokens to the cache (~$1.14 less) than what you did. ${PINGS_SENTENCE} of the cache windows you can set, ${NAMES.all1h} and ${NAMES.mainOn1h} were cheapest: wrote 1.2m fewer tokens to the cache (~$0.48 less) than what you did.`,
    },
  ];

  it.each(cases)('$what', ({ result, reads }) => {
    expect(verdictOf(result()).slice(0, reads.length)).toBe(reads);
  });

  it('a ping policy as cheap as any when it saves 2.5% and a window saves 1%', () => {
    const text = verdictOf(costing({ fixedPings: { cost: 97.5, written: 4_000_000, pings: 5 }, all1h: { cost: 99, written: 4_900_000 } }));

    expect(text.startsWith(`${NAMES.fixedPings} would have been as cheap as any policy over your 40 breaks in 3 sessions: `)).toBe(true);
    expect(text).toContain(`${PINGS_SENTENCE} ${NO_WINDOW}`);
  });

  it('no pings sentence when a window is named', () => {
    expect(verdictOf(costing({ fixedPings: { cost: 90, written: 4_000_000, pings: 5 }, all1h: { cost: 91, written: 4_500_000 } }))).not.toContain('does not send pings');
  });

  it('no single winner when two that can be set tie', () => {
    expect(verdictOf(costing({ all1h: { cost: 90, written: 4_000_000 }, mainOn1h: { cost: 91, written: 4_500_000 } }))).not.toContain('would have been');
  });

  const ALL_1H_WINS = `${NAMES.all1h} would have been cheapest over your 40 breaks in 3 sessions: `;

  it('no more and no fewer tokens when the winner wrote as many as was written', () => {
    const text = verdictOf(costing({ all1h: { cost: 90, written: 5_000_000 } }));

    expect(text.slice(0, ALL_1H_WINS.length)).toBe(ALL_1H_WINS);
    expect(text.slice(ALL_1H_WINS.length)).toMatch(/^wrote no more and no fewer tokens\b[^.]*\(~\$10 less\) than what you did\./);
  });

  // $85 to $110 against $80 to $125: the low end is $5 more, the high end $15 less, the point $10 less.
  it('the point of a range with one end below zero and one above, whose tooltip holds both ends, the lower first', () => {
    const result = costing({ all1h: { cost: 90, written: 4_000_000 } });
    const policies = result.policies.map((p) => (p.id === 'all1h' ? { ...p, total: { point: 90, low: 85, high: 110 } } : p));
    const markup = renderToStaticMarkup(createElement(ReplayVerdict, { replay: { ...result, policies } }));

    const text = said(markup);

    expect(text.slice(0, ALL_1H_WINS.length)).toBe(ALL_1H_WINS);
    expect(text.slice(ALL_1H_WINS.length)).toMatch(/^wrote 1\.0m fewer tokens to the cache \(~\$10 less\) than what you did\./);
    expect(tips(markup)).toContainEqual(expect.stringMatching(/\$15 less\b.*\$5\.00 more\b/));
  });

  // Failure 39 and 40.
  const counts: { breaks: number; sessions: number; reads: string }[] = [
    { breaks: 1, sessions: 1, reads: 'as cheap as any other policy over your 1 break in 1 session: none' },
    { breaks: 2, sessions: 1, reads: 'as cheap as any other policy over your 2 breaks in 1 session: none' },
    { breaks: 0, sessions: 2, reads: 'as cheap as any other policy with no breaks yet in 2 sessions: none' },
  ];

  it.each(counts)('$breaks breaks and $sessions sessions as "$reads"', ({ breaks, sessions, reads }) => {
    expect(verdictOf(costing({}, { breaks, sessions }))).toContain(reads);
  });

  // One 2-minute break. Actual 0.2 + 0.01 = 0.21; all 5-minute 0.125 + 0.01 = 0.135, and smart keep-warm, with no ping, the same.
  it('no smart keep-warm with fewer than 30 breaks, though it costs as little as the winner', () => {
    const text = verdictOf(replayed(awaySession([2 * MIN])));

    expect(text.startsWith(`${NAMES.all5m} would have been cheapest over your 1 break in 1 session: `)).toBe(true);
    expect(text).not.toContain(NAMES.smartKeepWarm);
  });

  it('that there is no priced request to compare yet, when there is none', () => {
    const text = verdictOf(replayed(unpricedWrites()));

    expect(text).toMatch(/(?:no priced request|nothing priced) to compare yet/);
    expect(text).toMatch(/fills? in as claude code runs on a model (?:that has|with) a price/);
    expect(text).not.toContain('would have been');
  });
});

describe("the tooltip of a sentence's figures", () => {
  type Build = () => Promise<ReactElement>;
  // Each is built after the mode is in storage, from modules loaded afresh.
  const verdict: Build = async () => createElement((await import('../ui/screens/ReplaySentences')).ReplayVerdict, { replay: replayed(twoWrites()) });
  const noCaching: Build = async () => createElement((await import('../ui/screens/ReplaySentences')).NoCachingSentence, { replay: replayed(twoWrites()) });
  const buildUp: Build = async () => createElement((await import('../ui/screens/ReplaySentences')).BuildUpSentence, { replay: replayed(twoWrites()) });
  const pingWorth: Build = async () => createElement((await import('../ui/screens/ReplaySentences')).PingWorthSentence, { charts: chartsOf(nonBusyGaps()).charts });

  // twoWrites() at a confirmed price: fixed pings save 1.1399 with 1,200,000 fewer written; no caching prices all 2,400,000 at 2.40.
  const each: { name: string; sentence: Build; full: RegExp }[] = [
    { name: 'verdict', sentence: verdict, full: /wrote 1,200,000 fewer tokens to the cache \(~?\$1\.14 less\)/ },
    { name: 'no-caching sentence', sentence: noCaching, full: /(?<![\d.,])2,400,000 tokens \(~?\$2\.40\)/ },
    { name: 'build-up sentence', sentence: buildUp, full: /wrote 1,200,000 fewer tokens to the cache \(~?\$1\.14 less\)/ },
  ];

  it.each(each)('opens on hover of every figure of the $name in Regular', async ({ sentence }) => {
    const workings = await inMode('regular', sentence, async (page) => {
      const opened: string[] = [];
      for (const trigger of triggersIn(page.root)) opened.push((await hoverWorking(trigger)) ?? '');
      return opened;
    });

    expect({ figures: workings.length > 0, unopened: workings.filter((working) => working.trim() === '') }).toEqual({ figures: true, unopened: [] });
  });

  // Ticket #93 Behaviour 6: a figure with neither a rounded token count nor a range has no tooltip; this one is a length.
  it('is not there for the length in the pings sentence', async () => {
    const found = await inMode('regular', pingWorth, (page) => ({ said: page.text().includes('cachewise does not send pings'), triggers: triggersIn(page.root).length }));

    expect(found).toEqual({ said: true, triggers: 0 });
  });

  it("opens on focus of the verdict's first figure in Regular", async () => {
    const open = await inMode('regular', verdict, async (page) => {
      const [first] = triggersIn(page.root);
      if (first === undefined) throw new Error('the verdict has no figure with a working');
      focusOnto(first.element);
      await settle();
      return first.popover.matches(':popover-open');
    });

    expect(open).toBe(true);
  });

  it("holds the exact tokens of the verdict's difference, and no price or checked date", async () => {
    const opened = await inMode('regular', verdict, (page) => workingsIn(page.root));

    expect({ exact: opened.some((working) => working?.includes('1,200,000') === true), beyond: beyondFigure(opened) }).toEqual({ exact: true, beyond: [] });
  });

  it.each(each)('gives way to the figure in full in the $name in Accessible, with no working list', async ({ sentence, full }) => {
    const found = await inMode('accessible', sentence, (page) => ({ text: said(page.markup()), triggers: triggersIn(page.root).length, lists: listsIn(page.root).length }));

    expect(found).toEqual({ text: expect.stringMatching(full), triggers: 0, lists: 0 });
  });
});

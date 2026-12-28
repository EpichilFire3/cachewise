import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Break } from '../core/breaks';
import type { HookReplay as Hook } from '../core/hook';
import type { ReplayResult } from '../core/replay';
import { Replay } from '../ui/screens/Replay';
import { OutlastSentence } from '../ui/screens/ReplaySentences';
import { inMode, triggersIn, workingsIn } from './chartTipsRig';
import { settle } from './detailsRig';
import { listsIn, restoreStorage } from './displayModeRig';
import { elementsIn, pointerOff, pointerOnto } from './fakePage';
import { T0 } from './jsonl';
import { awaySession, chartsOf, MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { brk } from './timeAxisRig';
import { replayed, responseOf, sectionUnder, twoWrites } from './verdictFixtures';

// Spec e4-replay-and-session-pages Behaviour 16, 19 and 34, Failure 39 and 40: the panel "How often do I outlast the
// cache?" and what its dots say, with the figures of ticket #93 Behaviour 4, 6 and 10. Text is lower case, but for a
// tip, read as it is shown.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const HEADING = 'how often do i outlast the cache?';

const sentenceOf = (breaks: Break[]): string => said(renderToStaticMarkup(createElement(OutlastSentence, { breaks })));

const COLD: Partial<Break> = { isColdReturn: true, tokens: 40_000 };

describe('the outlast sentence', () => {
  // Past 5 minutes: 6, 60, 61 and 90, the last one busy. Past an hour: 61 and 90. Exactly 5 and exactly 60 are not.
  it('counts the breaks strictly longer than 5 minutes and 1 hour and the cold returns', () => {
    const breaks = [brk(2), brk(5), brk(6, COLD), brk(60), brk(61, COLD), brk(90, { busy: true, ...COLD })];

    expect(sentenceOf(breaks)).toContain('4 of your 6 breaks outlasted 5 min and 2 outlasted 1 h; 3 came back to a cold cache.');
  });

  it('counts one break in the singular', () => {
    const text = sentenceOf([brk(6)]);

    expect({ one: /\b1 of your 1 break outlasted 5 min\b/.test(text), plural: text.includes('1 breaks') }).toEqual({ one: true, plural: false });
  });
});

describe('the outlast panel', () => {
  const sectionOf = (result: ReplayResult): string => sectionUnder(renderSeeded([[['replay'], responseOf(result)]], createElement(Replay), NOW), HEADING);

  // Two breaks on the 1-hour window, each answered by a warm read.
  it('opens the panel with the sentence', () => {
    const sentence = '1 of your 2 breaks outlasted 5 min and ';

    expect(said(sectionOf(replayed(awaySession([2 * MIN, 12 * MIN])))).slice(0, sentence.length)).toBe(sentence);
  });

  // twoWrites() has priced requests and no human prompt, so no break.
  it('says what a break is and that none has ended yet, with no chart', () => {
    const section = sectionOf(replayed(twoWrites()));

    const text = said(section);
    expect({
      what: /\bbreaks? (?:is|are|means)\b/.test(text),
      none: /\b(?:none|no|not)\b[^.]*\bended\b/.test(text),
      counted: text.includes('outlasted'),
      drawing: section.includes('<svg'),
    }).toEqual({ what: true, none: true, counted: false, drawing: false });
  });
});

describe("a dot's tip", () => {
  // The busy break that came back cold ended at 20:00 UTC; the two charts draw the same marks (Behaviour 14).
  const ONE = brk(17, { busy: true, isColdReturn: true, tokens: 123_456, session: 'Cold study qx' });

  /** The two charts over the breaks, each built after the mode is in storage. */
  function chartsWith(breaks: Break[]): { outlast: () => Promise<ReactElement>; zones: () => Promise<ReactElement> } {
    vi.stubEnv('TZ', 'UTC');
    return {
      outlast: async () => createElement((await import('../ui/screens/ReplayCharts')).OutlastChart, { breaks }),
      zones: async () => createElement((await import('../ui/screens/ReplayCharts')).ZonesChart, { ...chartsOf([]), breaks }),
    };
  }

  /** The rows of both charts' values tables in Accessible, each as one text, lower case. */
  async function valuesOf(breaks: Break[]): Promise<string[][]> {
    const { outlast, zones } = chartsWith(breaks);
    const read = (build: () => Promise<ReactElement>): Promise<string[]> => inMode('accessible', build, (page) => [...page.markup().matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => said(m[0])));
    return [await read(outlast), await read(zones)];
  }

  interface Hovered {
    /** Whether the chart draws a mark at all. */
    drawn: boolean;
    /** How many marks a screen reader has no name for. */
    unnamed: number;
    /** The text of every popover shown while the pointer is on a mark. */
    opened: string[];
  }

  /** The marks of both charts in Regular, dots and zones alike, each hovered in turn. */
  async function marksOf(breaks: Break[]): Promise<Hovered[]> {
    const { outlast, zones } = chartsWith(breaks);
    const read = (build: () => Promise<ReactElement>): Promise<Hovered> =>
      inMode('regular', build, async (page) => {
        const marks = elementsIn(page.root).filter((element) => element.hasAttribute('data-tip'));
        const opened: string[] = [];
        for (const mark of marks) {
          pointerOnto(mark);
          await settle();
          opened.push(...(page.root.ownerDocument?.openPopovers ?? []).map((popover) => popover.textContent));
          pointerOff(mark);
          await settle();
        }
        return { drawn: marks.length > 0, unnamed: marks.filter((mark) => (mark.getAttribute('aria-label') ?? '').trim() === '').length, opened };
      });
    return [await read(outlast), await read(zones)];
  }

  const facts: { fact: string; marker: RegExp }[] = [
    { fact: 'the length', marker: /\b17[ -]?min/ },
    { fact: 'when it ended', marker: /\b20:00\b/ },
    { fact: 'the session', marker: /cold study qx/ },
    { fact: 'that it was busy', marker: /\bbusy\b/ },
    { fact: 'that it came back cold', marker: /\bcold\b(?! study)/ },
    { fact: 'the tokens re-read', marker: /(?<![\d.,])123,456 tokens\b/ },
  ];

  // Ticket #93 Behaviour 6 leaves a dot no tooltip; the break in words is in the values table.
  it.each(facts)('leaves $fact to the row of a dot in the values table of both charts', async ({ marker }) => {
    const found = await valuesOf([ONE]);

    expect(found.map((rows) => rows.some((row) => marker.test(row)))).toEqual([true, true]);
  });

  // Ticket #93 Behaviour 6: "A tooltip exists only on a rounded figure." A mark shows none, whatever it re-read.
  it.each([
    { what: 'a cold return with tokens re-read', one: ONE },
    { what: 'a warm return', one: brk(17) },
  ])('opens on no mark of either chart for $what, and each mark keeps its name', async ({ one }) => {
    const bare = { drawn: true, unnamed: 0, opened: [] };

    expect(await marksOf([one])).toEqual([bare, bare]);
  });
});

const HOOK: Hook = {
  gaps: 200,
  unpricedGaps: 0,
  rows: [
    {
      minutes: 10,
      current: true,
      notifies: 123,
      perDay: 6,
      nearMisses: { count: 41, money: { point: 17.75, low: 17.75, high: 17.75 }, tokens: 2_300_000, pricedTokens: 2_300_000 },
      ceiling: { count: 72, money: { point: 45.93, low: 45.93, high: 45.93 }, tokens: 5_100_000, pricedTokens: 5_100_000 },
      backInTime: 38,
      neverResumed: 13,
    },
  ],
  inputs: { prices: {}, days: 21 },
};

// Ticket #93 Behaviour 6 and 10: a rounded figure has a tooltip in Regular and is printed in full in Accessible, and an
// exact one has none. Each is built after the mode is in storage, from modules loaded afresh.
describe('the tooltip of the figures', () => {
  const breaks = [brk(2), brk(6, COLD), brk(61), brk(90, { busy: true, end: T0 + 900 * MIN })];
  const outlast = async (): Promise<ReactElement> => createElement((await import('../ui/screens/ReplaySentences')).OutlastSentence, { breaks });
  const rounded: { name: string; build: () => Promise<ReactElement>; full: string }[] = [
    { name: 'line under the strip', build: async () => createElement((await import('../ui/screens/ReplaySentences')).ZonesNote, { median: chartsOf([]).median }), full: '100,000 tokens' },
    { name: 'notify before cold section', build: async () => createElement((await import('../ui/screens/HookReplay')).HookReplay, { hook: HOOK }), full: '2,300,000' },
  ];
  // The outlast sentence counts 3 past 5 minutes, 2 past an hour and 1 cold, none of them rounded.
  const each = [{ name: 'outlast sentence', build: outlast, full: '3 of your 4 breaks' }, ...rounded];

  it.each(rounded)('opens on hover of every rounded figure of the $name', async ({ build }) => {
    const workings = await inMode('regular', build, (page) => workingsIn(page.root));

    expect({ figures: workings.length > 0, unopened: workings.filter((working) => (working ?? '').trim() === '') }).toEqual({ figures: true, unopened: [] });
  });

  it('is not there for the counts of the outlast sentence, which are exact', async () => {
    const found = await inMode('regular', outlast, (page) => ({ counted: page.text().includes('3 of your 4 breaks'), triggers: triggersIn(page.root).length }));

    expect(found).toEqual({ counted: true, triggers: 0 });
  });

  it.each(each)('gives way to the figures in full in the $name in Accessible, with no working list', async ({ build, full }) => {
    const found = await inMode('accessible', build, (page) => ({ text: said(page.markup()), triggers: triggersIn(page.root).length, lists: listsIn(page.root).length }));

    expect(found).toEqual({ text: expect.stringContaining(full), triggers: 0, lists: 0 });
  });
});

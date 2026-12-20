import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Break } from '../core/breaks';
import type { HookReplay as Hook } from '../core/hook';
import type { ReplayResult } from '../core/replay';
import { Replay } from '../ui/screens/Replay';
import { OutlastSentence } from '../ui/screens/ReplaySentences';
import { hoverWorking, inMode, triggersIn, workingsIn } from './chartTipsRig';
import { listsIn, restoreStorage } from './displayModeRig';
import { elementsIn } from './fakePage';
import { T0 } from './jsonl';
import { awaySession, chartsOf, MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { brk } from './timeAxisRig';
import { replayed, responseOf, sectionUnder, twoWrites } from './verdictFixtures';

// Spec e4-replay-and-session-pages Behaviour 16, 19 and 34, Failure 39 and 40: the panel "How often do I outlast the
// cache?" and what its dots say. Text is lower case, but for a tip, read as it is shown.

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

    expect(sentenceOf(breaks)).toContain('4 of your 6 breaks outlasted 5 minutes and 2 outlasted 1 hour; 3 came back to a cold cache.');
  });

  it('counts one break in the singular', () => {
    const text = sentenceOf([brk(6)]);

    expect({ one: /\b1 of your 1 break outlasted 5 minutes\b/.test(text), plural: text.includes('1 breaks') }).toEqual({ one: true, plural: false });
  });
});

describe('the outlast panel', () => {
  const sectionOf = (result: ReplayResult): string => sectionUnder(renderSeeded([[['replay'], responseOf(result)]], createElement(Replay), NOW), HEADING);

  // Two breaks on the 1-hour window, each answered by a warm read.
  it('opens the panel with the sentence', () => {
    const sentence = '1 of your 2 breaks outlasted 5 minutes and ';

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

  async function tipsOf(breaks: Break[]): Promise<string[][]> {
    vi.stubEnv('TZ', 'UTC');
    const outlast = async (): Promise<ReactElement> => createElement((await import('../ui/screens/ReplayCharts')).OutlastChart, { breaks });
    const zones = async (): Promise<ReactElement> => createElement((await import('../ui/screens/ReplayCharts')).ZonesChart, { ...chartsOf([]), breaks });
    const read = (build: () => Promise<ReactElement>): Promise<string[]> =>
      inMode('regular', build, async (page) => {
        const texts: string[] = [];
        for (const trigger of triggersIn(page.root).filter(({ element }) => element.hasAttribute('data-tip'))) texts.push((await hoverWorking(trigger)) ?? '');
        return texts;
      });
    return [await read(outlast), await read(zones)];
  }

  const facts: { fact: string; marker: RegExp }[] = [
    { fact: 'the length', marker: /\b17[ -]?min/ },
    { fact: 'when it ended', marker: /\b20:00\b/ },
    { fact: 'the session', marker: /Cold study qx/ },
    { fact: 'that it was busy', marker: /\bbusy\b/i },
    { fact: 'that it came back cold', marker: /\bcold\b(?! study)/i },
    { fact: 'the tokens re-read', marker: /\b(?:123,456|123\.5k) tokens\b/ },
  ];

  it.each(facts)('says $fact in the tip of a dot on both charts', async ({ marker }) => {
    const found = await tipsOf([ONE]);

    expect(found.map((tips) => tips.some((tip) => marker.test(tip)))).toEqual([true, true]);
  });

  it('gives no tokens re-read for a warm return', async () => {
    const [tips = []] = await tipsOf([brk(17)]);

    expect({ drawn: tips.length, tokens: tips.filter((tip) => /\d tokens\b/.test(tip)) }).toEqual({ drawn: 1, tokens: [] });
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

// Behaviour 34: "Every figure in a sentence shows its working as figures do today", and in Accessible "no working list
// is printed inside a paragraph". Each is built after the mode is in storage, from modules loaded afresh.
describe('the working of the figures', () => {
  const breaks = [brk(2), brk(6, COLD), brk(61), brk(90, { busy: true, end: T0 + 900 * MIN })];
  const each: { name: string; build: () => Promise<ReactElement> }[] = [
    { name: 'outlast sentence', build: async () => createElement((await import('../ui/screens/ReplaySentences')).OutlastSentence, { breaks }) },
    { name: 'line under the strip', build: async () => createElement((await import('../ui/screens/ReplaySentences')).ZonesNote, { median: chartsOf([]).median }) },
    { name: 'notify before cold section', build: async () => createElement((await import('../ui/screens/HookReplay')).HookReplay, { hook: HOOK }) },
  ];

  it.each(each)('opens a working on hover of every figure of the $name', async ({ build }) => {
    const workings = await inMode('regular', build, (page) => workingsIn(page.root));

    expect({ figures: workings.length > 0, unopened: workings.filter((working) => (working ?? '').trim() === '') }).toEqual({ figures: true, unopened: [] });
  });

  // Seven breaks, so that the count of breaks is the one figure that reads 7: 5 outlasted 5 minutes, 3 outlasted an hour, 1 came back cold.
  it('opens a working on hover of the count of breaks in the outlast sentence', async () => {
    const seven = [brk(2), brk(3), brk(6, COLD), brk(7), brk(61), brk(62), brk(90, { busy: true })];
    const build = async (): Promise<ReactElement> => createElement((await import('../ui/screens/ReplaySentences')).OutlastSentence, { breaks: seven });

    const workings = await inMode('regular', build, async (page) => {
      const counts = triggersIn(page.root).filter(({ element }) => /(?<![\d.,])7(?![\d.,])/.test(element.textContent ?? ''));
      const opened: (string | null)[] = [];
      for (const trigger of counts) opened.push(await hoverWorking(trigger));
      return opened;
    });

    expect({ figure: workings.length > 0, unopened: workings.filter((working) => (working ?? '').trim() === '') }).toEqual({ figure: true, unopened: [] });
  });

  it.each(each)('prints no working inside a paragraph of the $name in Accessible', async ({ build }) => {
    const found = await inMode('accessible', build, (page) => ({
      printed: listsIn(page.root).length > 0,
      inParagraph: elementsIn(page.root).filter((e) => e.nodeName === 'P' && elementsIn(e).some((inner) => ['DL', 'UL', 'OL'].includes(inner.nodeName))).length,
    }));

    expect(found).toEqual({ printed: true, inParagraph: 0 });
  });
});

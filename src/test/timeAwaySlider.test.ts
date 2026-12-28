import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Window } from '../core/pricing';
import type { ReplayResponse } from '../server/app';
import { RequestTimeline } from '../ui/components/RequestTimeline';
import { TimeAway } from '../ui/components/TimeAway';
import { readHeatColour } from '../ui/lib/heat';
import { beyondFigure } from './chartTipsRig';
import { norm } from './detailsRig';
import { listsIn, restoreStorage } from './displayModeRig';
import { elementsIn } from './fakePage';
import { type HomeOptions, type HomePage, openHome, replayOf, sectionMarkup, SLIDER, unpricedReplay } from './homeRig';
import { T0 } from './jsonl';
import { MIN, PREFIX } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said, tips } from './statementText';
import { attrOf } from './theme';

// Spec e3-landing-and-setup Behaviour 10 to 18, its figures as ticket #93 Behaviour 2 to 6 and 10 give them: the
// time-away slider Home and the Guide share. The prefix is
// 100,000 tokens at $8 per million (homeRig.ts): read for $0.08, written for $1.00 on the 5-minute window, 12.5
// times as much. The example numbers, on the 1-hour window, read for $0.05 and write for $1.00, 20 times.
// Text is lower case (statementText.ts).

const open: HomePage[] = [];

async function opened(options: HomeOptions = {}): Promise<HomePage> {
  const page = await openHome(options);
  open.push(page);
  return page;
}

afterEach(async () => {
  for (const { page } of open.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The slider as it first stands, with no page. */
const still = (replay: ReplayResponse): string => renderSeeded([], createElement(TimeAway, { replay }), NOW);

const count = (text: string, phrase: string): number => text.toLowerCase().split(phrase).length - 1;

/** The tooltips in the markup; a chart's one popover is empty until a hover fills it. */
const tooltips = (markup: string): string[] => tips(markup).filter((tip) => tip !== '');

describe('the slider as it opens', () => {
  it('holds its parts in order', () => {
    const markup = still(replayOf()).toLowerCase();
    const parts = ['drag to see what a break costs', 'typical conversation', 'type="range"', 'next message finds', 'read from cache', 'cost of the next message'];

    const places = parts.map((part) => markup.indexOf(part));

    expect({ missing: parts.filter((_, k) => places[k] === -1), places }).toEqual({ missing: [], places: [...places].sort((a, b) => a - b) });
  });

  it('stands at 0 minutes, paused', () => {
    const markup = still(replayOf());
    const slider = [...markup.matchAll(/<input\b[^>]*>/g)].map((m) => m[0]).find((tag) => attrOf(tag, 'type') === 'range') ?? '';

    expect({ value: attrOf(slider, 'value'), play: /\bplay\b/.test(said(markup)), pause: /\bpause\b/.test(said(markup)) }).toEqual({ value: '0', play: true, pause: false });
  });

  it('shows warm beside cold', () => {
    const text = said(still(replayOf()));

    expect(['read from cache', 'written again', '100k tokens (~$0.08)', '100k tokens (~$1.00)'].filter((shown) => !text.includes(shown))).toEqual([]);
  });
});

describe('the conversation it prices', () => {
  // Ticket #93 does not say whether a cache window is named in words or as a length, so both are read.
  const rows: { window: string; replay: () => ReplayResponse; line: RegExp }[] = [
    { window: '5 minutes', replay: () => replayOf({ write5m: 84_321 }), line: /your typical conversation: 84k(?: tokens)? on model-r, kept for 5 min(?:utes)?\./ },
    { window: '1 hour', replay: () => replayOf({ write1h: 84_321 }), line: /your typical conversation: 84k(?: tokens)? on model-r, kept for 1 h(?:our)?\./ },
  ];

  it.each(rows)('names its size, its model and $window', ({ replay, line }) => {
    expect(said(still(replay()))).toMatch(line);
  });

  // Ticket #93 Behaviour 6: the exact count and nothing else, so no price.
  it('holds its exact size in its tooltip, and no price', () => {
    const shown = tooltips(still(replayOf({ write5m: 84_321 })));

    expect({ exact: shown.includes('84,321 tokens.'), beyond: beyondFigure(shown) }).toEqual({ exact: true, beyond: [] });
  });

  it('says the numbers are examples given no priced request', () => {
    const text = said(still(unpricedReplay()));

    expect({ example: /example numbers, not yours: 100k(?: tokens)? on .{1,60}, kept for 1 h(?:our)?\./.test(text), yours: text.includes('your typical conversation') }).toEqual({ example: true, yours: false });
  });
});

describe('the sentence', () => {
  // How the time itself is written is not stated (ambiguous row).
  const rows: { what: string; replay: () => ReplayResponse; minutes: number; sentence: RegExp }[] = [
    {
      what: 'a 5-minute window',
      replay: replayOf,
      minutes: 5,
      sentence: /after [^.:]{1,40} away your next message finds the cache warm and reuses the conversation: 100k tokens \(~\$0\.08\)\./,
    },
    {
      what: 'a 5-minute window',
      replay: replayOf,
      minutes: 6,
      sentence:
        /after [^.:]{1,40} away your next message finds the cache cold and reads the conversation from scratch: 100k tokens \(~\$1\.00\), 12\.5x the price of coming back in time\./,
    },
    {
      what: 'the example numbers',
      replay: unpricedReplay,
      minutes: 60,
      sentence: /after [^.:]{1,40} away your next message finds the cache warm and reuses the conversation: 100k tokens \(~\$0\.05\)\./,
    },
    {
      what: 'the example numbers',
      replay: unpricedReplay,
      minutes: 61,
      sentence:
        /after [^.:]{1,40} away your next message finds the cache cold and reads the conversation from scratch: 100k tokens \(~\$1\.00\), 20x the price of coming back in time\./,
    },
  ];

  it.each(rows)('at $minutes minutes over $what', async ({ replay, minutes, sentence }) => {
    const home = await opened({ replay: replay() });

    await home.dragTo(minutes);

    expect(said(home.page.markup())).toMatch(sentence);
  });

  // Ticket #93 Behaviour 6: a tooltip holds no multiplier and no formula, so the slider's hold the exact count alone.
  it('keeps the division behind 20x out of every tooltip', async () => {
    const home = await opened({ replay: unpricedReplay() });

    await home.dragTo(61);

    const shown = tooltips(sectionMarkup(home.page.markup(), SLIDER));
    expect({ exact: shown.includes('100,000 tokens.'), beyond: beyondFigure(shown) }).toEqual({ exact: true, beyond: [] });
  });

  // Bug #90, with ticket #93 Behaviour 10: in Accessible the sentence's live region announces each figure in full, and
  // no working list is printed.
  it('announces the cost in full from one live region in Accessible, with no list in a paragraph', async () => {
    const nesting: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((format: unknown) => {
      if (/cannot be a descendant of|cannot contain a nested/.test(String(format))) nesting.push(String(format));
    });
    const home = await opened({ storage: { kind: 'working', mode: 'accessible' } });

    await home.dragTo(6);

    const elements = elementsIn(home.page.root);
    const region = elements.find((e) => e.getAttribute('role') === 'status' && /next message finds/.test(e.textContent));
    const paragraphs = elements.filter((e) => e.nodeName === 'P');
    const inParagraph = elements.filter((e) => e.nodeName === 'DL' && paragraphs.some((p) => p.contains(e)));

    expect({
      announced: norm(region?.textContent ?? ''),
      lists: region ? listsIn(region).length : null,
      inParagraph: inParagraph.length,
      nesting,
    }).toEqual({
      announced: expect.stringMatching(/100,000 tokens \(~?\$1\.00\), 12\.5x the price of coming back in time/),
      lists: 0,
      inParagraph: 0,
      nesting: [],
    });
  });
});

describe('the drawings', () => {
  /** How often the phrase is on Home at the minute. */
  async function times(minutes: number, phrase: string): Promise<number> {
    const home = await opened();
    await home.dragTo(minutes);
    return count(said(home.page.markup()), phrase);
  }

  it('read the cache at 5 minutes and not at 6', async () => {
    const warm = await times(5, 'read from cache');
    const cold = await times(6, 'read from cache');

    expect(warm).toBeGreaterThan(cold);
  });

  // The sentence, the first row's caption and the graph's marker each state the price of the next message.
  it('put the marker at the read price at 5 minutes and not at 6', async () => {
    const warm = await times(5, '~$0.08');
    const cold = await times(6, '~$0.08');

    expect(warm - cold).toBeGreaterThanOrEqual(3);
  });
});

describe('the slider on Home and in the Guide', () => {
  /** The drawings in document order, ids React made for this page left out. */
  const drawings = (markup: string): { svg: string; end: number }[] =>
    [...markup.matchAll(/<svg\b[\s\S]*?<\/svg>/g)].map((m) => ({
      svg: m[0].replace(/\s(?:id|for|aria-describedby|aria-labelledby|popovertarget)="[^"]*"/g, ''),
      end: (m.index ?? 0) + m[0].length,
    }));

  const sentenceIn = (markup: string): string => /after [^.:]{1,40} away your next message finds .*?\.(?=\s|$)/.exec(said(markup))?.[0] ?? 'no sentence';

  async function markupAt(screen: HomeOptions['screen'], minutes: number): Promise<string> {
    const shown = await openHome({ screen });
    try {
      await shown.dragTo(minutes);
      return shown.page.markup();
    } finally {
      await shown.page.unmount();
    }
  }

  /** Home's drawings are all the slider's: the two rows of blocks and the cost graph. */
  const homeDrawings = (markup: string): string[] => drawings(markup).map((d) => d.svg);

  const rows: { minutes: number }[] = [{ minutes: 3 }, { minutes: 5 }, { minutes: 6 }];

  it.each(rows)('agrees at $minutes minutes', async ({ minutes }) => {
    const home = await markupAt('home', minutes);
    const guide = await markupAt('how it works', minutes);

    const drawn = homeDrawings(home);

    expect({ enough: drawn.length >= 3, sentence: sentenceIn(home), drawn }).toEqual({
      enough: true,
      sentence: expect.stringMatching(/^after /),
      drawn: homeDrawings(guide).slice(0, drawn.length),
    });
    expect(sentenceIn(guide)).toBe(sentenceIn(home));
  });

  // Behaviour 35: the slider, then the request timeline, then the early change, which says it is an illustration.
  it('turns the request timeline cold past the window', async () => {
    const sliderDrawings = homeDrawings(await markupAt('home', 5)).length;
    const timeline = (markup: string): string => {
      const from = drawings(markup)[sliderDrawings - 1]?.end ?? markup.length;
      const to = markup.toLowerCase().indexOf('illustration', from);
      return to < 0 ? '' : markup.slice(from, to);
    };

    const within = count(timeline(await markupAt('how it works', 5)), 'cold');
    const past = count(timeline(await markupAt('how it works', 6)), 'cold');

    expect(past).toBeGreaterThan(within);
  });
});

// #83, from the spec's persona: a developer who has never heard of prompt caching. The sentence says "the
// conversation"; a panel that says "prefix" also says what it is, as "prefix: ...", "prefix (...)" or "the
// prefix, the ...". Accessible prints the workings, so they count there.
describe('the word prefix', () => {
  const SAYS_WHAT_IT_IS = /\bprefix\b(?::|\s\()|\bprefix, (?:the|that|which|what)\b|\bprefix (?:is|means) (?:the|what|everything|all)\b/;

  /** The slider's three panels as a reader sees them: the slider and its sentence, the two rows of blocks, the cost graph. */
  function sliderPanels(markup: string): string[] {
    const panels = markup.split(/(?=<section\b)/).map(said);
    const at = panels.findIndex((panel) => panel.startsWith(SLIDER));
    if (at < 0) throw new Error('no panel opens with the slider heading');
    return panels.slice(at, at + 3);
  }

  const modes: { what: string; options: HomeOptions }[] = [
    { what: 'Regular mode', options: {} },
    { what: 'Accessible mode', options: { storage: { kind: 'working', mode: 'accessible' } } },
  ];

  it.each(modes)("is said on Home's slider only on a panel that says what it is, in $what", async ({ options }) => {
    const home = await opened(options);

    const unexplained = sliderPanels(home.page.markup())
      .filter((panel) => /\bprefix/.test(panel) && !SAYS_WHAT_IT_IS.test(panel))
      .map((panel) => ({ panel: panel.slice(0, 40), says: /(?:\S+\s+){0,5}\S*\bprefix\S*(?:\s+\S+){0,5}/.exec(panel)?.[0] ?? '' }));

    expect(unexplained).toEqual([]);
  });

  it.each(modes)("leaves the Guide's slider in Home's words, in $what", async ({ options }) => {
    const home = await opened(options);
    const guide = await opened({ ...options, screen: 'how it works' });

    expect(sliderPanels(guide.page.markup())).toEqual(sliderPanels(home.page.markup()));
  });
});

// The ramp of themeColours.test.ts: heat-0 #2b2a6b, the coldest, heat-1 #7a2a8f, heat-4 #f6c443, the hottest.
const COLDEST = /--heat-0|#2b2a6b|rgb\(43[, ]+42[, ]+107\)/i;

describe('readHeatColour', () => {
  const ends: { end: string; warmth: number; stop: RegExp }[] = [
    { end: 'hottest stop at 0 minutes away', warmth: 1, stop: /--heat-4|#f6c443|rgb\(246[, ]+196[, ]+67\)/i },
    { end: 'second-coldest stop at the end of the window', warmth: 0, stop: /--heat-1|#7a2a8f|rgb\(122[, ]+42[, ]+143\)/i },
  ];

  it.each(ends)('is the $end', ({ warmth, stop }) => {
    expect(readHeatColour(warmth)).toMatch(stop);
  });

  it('is never the coldest stop, and moves with the warmth', () => {
    const colours = [1, 0.75, 0.5, 0.25, 0.1, 0].map((warmth) => readHeatColour(warmth));

    expect({ coldest: colours.filter((colour) => COLDEST.test(colour)), different: new Set(colours).size }).toEqual({ coldest: [], different: 6 });
  });
});

describe('RequestTimeline', () => {
  const rows: { window: Window; gap: number }[] = [
    { window: '5m', gap: 5 },
    { window: '1h', gap: 59 },
    { window: '1h', gap: 60 },
  ];

  it.each(rows)('never draws a $gap-minute gap on the $window window in the coldest colour', ({ window, gap }) => {
    const requests = [T0, T0 + gap * MIN].map((ts) => ({ ts, window }));

    expect(renderToStaticMarkup(createElement(RequestTimeline, { requests, awayMinutes: 0 }))).not.toMatch(COLDEST);
  });
});

const LONG = 30_000;

describe('Play', () => {
  const HOUR_WINDOW = (): ReplayResponse => replayOf({ write1h: PREFIX });

  // "Still positions" are the 3 to 6 stops playback.test.ts holds the playback to; a glide passes through far more.
  const modes: { what: string; options: HomeOptions }[] = [
    { what: 'reduced motion', options: { reduced: true } },
    { what: 'Accessible mode', options: { storage: { kind: 'working', mode: 'accessible' } } },
  ];

  it.each(modes)('steps through still positions with $what', async ({ options }) => {
    const home = await opened({ replay: HOUR_WINDOW(), ...options });
    await home.pressPlay();

    const positions = [...new Set(await home.run(12_000))].filter((minutes) => minutes !== 0);

    expect({ positions, few: positions.length >= 3 && positions.length <= 6, end: positions.at(-1) }).toMatchObject({ few: true, end: 120 });
  }, LONG);

  it('stops when the slider is moved', async () => {
    const home = await opened({ replay: HOUR_WINDOW() });
    await home.pressPlay();
    const playing = home.button().toLowerCase();
    await home.run(2_000);
    // The play stands near 30 after 2000 ms of a 0 to 120 range over 8000 ms; 90 is a clear move from there.
    await home.dragTo(90);

    const after = await home.run(3_000);

    expect({ playing, stood: [...new Set(after)], button: home.button().toLowerCase() }).toEqual({ playing: 'pause', stood: [90], button: 'play' });
  }, LONG);
});

describe('the keys', () => {
  // From 5 of 10 minutes.
  const keys: { key: string; moves: (minutes: number) => boolean; where: string }[] = [
    { key: 'ArrowRight', moves: (minutes) => minutes > 5, where: 'forward' },
    { key: 'ArrowLeft', moves: (minutes) => minutes < 5, where: 'back' },
    { key: 'PageUp', moves: (minutes) => minutes > 5, where: 'forward' },
    { key: 'PageDown', moves: (minutes) => minutes < 5, where: 'back' },
    { key: 'Home', moves: (minutes) => minutes === 0, where: 'to 0' },
    { key: 'End', moves: (minutes) => minutes === 10, where: 'to 10' },
  ];

  it.each(keys)('move the slider $where on $key', async ({ key, moves }) => {
    const home = await opened();
    await home.dragTo(5);

    await home.key(key);

    const minutes = home.minutes();
    expect({ minutes, moved: moves(minutes) }).toMatchObject({ moved: true });
  });

  const modes: { what: string; options: HomeOptions }[] = [
    { what: 'Regular mode', options: {} },
    { what: 'reduced motion', options: { reduced: true } },
    { what: 'Accessible mode', options: { storage: { kind: 'working', mode: 'accessible' } } },
  ];

  it.each(modes)('turn the sentence cold past the window in $what', async ({ options }) => {
    const home = await opened(options);
    await home.dragTo(5);

    await home.key('End');

    expect(said(home.page.markup())).toContain('finds the cache cold');
  });
});

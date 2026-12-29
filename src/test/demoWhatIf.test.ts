import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compareOptions } from '../core/verdict';
import type { ReplayResponse, WeekResponse } from '../server/app';
import { Replay } from '../ui/screens/Replay';
import { closeDemos, demoApp } from './demoRig';
import { getJson, removeTempDirs } from './jsonl';
import { liveOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded, withoutPopovers } from './screens';
import { said } from './statementText';
import { attrOf, elementAt, elementOf, hides } from './theme';
import { sectionUnder } from './verdictFixtures';

// Spec Behaviour 1, 57, 60 and 61 on the shipped sample: What-if drawn in Regular from what the demo's own API serves.
// As in demoStory.test.ts the clock is frozen (Date only) at the instant the test starts, which is the demo's startup,
// and no total of the sample is asserted, only the spec's bounds. Text is lower case (statementText.ts).

let start = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  start = Date.now();
});

afterEach(async () => {
  await closeDemos();
  vi.useRealTimers();
  await removeTempDirs();
});

const BARS = 'which setting is cheapest?';
const BREAKS = 'how long are your breaks?';

const replayOfDemo = async (): Promise<ReplayResponse> => getJson<ReplayResponse>((await demoApp(start)).app, '/api/replay');

const demoScreen = async (): Promise<string> => renderSeeded([[['replay'], await replayOfDemo()]], createElement(Replay), start);

const OPEN_TAG = /<[a-zA-Z][\w-]*\b[^>]*>/g;

/** The whole elements whose opening tag passes, in document order, nested ones too. */
const elementsWhere = (markup: string, passes: (tag: string) => boolean): string[] =>
  [...markup.matchAll(OPEN_TAG)].filter((m) => passes(m[0])).map((m) => elementAt(markup, m.index ?? 0));

/** The markup with each outermost element whose opening tag passes put through `change`. */
function changed(markup: string, passes: (tag: string) => boolean, change: (element: string) => string): string {
  let out = '';
  let from = 0;
  for (const m of markup.matchAll(OPEN_TAG)) {
    const index = m.index ?? 0;
    if (index < from || !passes(m[0])) continue;
    const element = elementAt(markup, index);
    out += markup.slice(from, index) + change(element);
    from = index + element.length;
  }
  return out + markup.slice(from);
}

/** Whether a sighted reader does not see the element; one that is only aria-hidden is seen. */
function isUnseen(tag: string): boolean {
  const el = elementOf(tag);
  return el.tag === 'title' || hides({ ...el, attrs: el.attrs.filter((name) => name !== 'aria-hidden') });
}

/** What a reader sees with nothing pressed: no popover, no hidden element, and of a closed disclosure its summary alone. */
function visibleText(markup: string): string {
  const seen = changed(withoutPopovers(markup), isUnseen, () => '');
  const isClosed = (tag: string): boolean => elementOf(tag).tag === 'details' && attrOf(tag, 'open') === undefined;
  return said(changed(seen, isClosed, (details) => /<summary\b[\s\S]*?<\/summary>/.exec(details)?.[0] ?? ''));
}

const wordsOf = (text: string): string[] => text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));

describe('What-if on the demo', () => {
  it('opens with a 1-hour option and a saving of 10% or more', async () => {
    const [first = ''] = elementsWhere(await demoScreen(), (tag) => elementOf(tag).classes.includes('panel'));
    const sentence = /1-hour cache: (?:main chat|helpers|everything) would have saved ~\$[\d.,]+ \((\d+)%\) over your \d+ breaks in \d+ sessions\./.exec(said(first));

    expect(Number(sentence?.[1] ?? Number.NaN)).toBeGreaterThanOrEqual(10);
  });

  it('labels no bar, row or line 5-minute or No caching', async () => {
    const markup = await demoScreen();
    const drawn = [sectionUnder(markup, BARS), ...elementsWhere(markup, (tag) => ['table', 'svg'].includes(elementOf(tag).tag))].map(said);

    expect({ bars: drawn[0]?.includes('1-hour cache: main chat'), labelled: drawn.filter((text) => /5-minute|no caching/.test(text)) }).toEqual({ bars: true, labelled: [] });
  });

  // The two headings and the sentence are held too, so that the count is of a whole screen; by the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4) no table stands under either.
  it('has 380 visible words or less', async () => {
    const text = visibleText(await demoScreen());

    expect(['would have saved', BARS, BREAKS].filter((part) => !text.includes(part))).toEqual([]);
    expect(wordsOf(text).length).toBeLessThanOrEqual(380);
  });

  // Behaviour 1: "A policy is called an option and a tie "about the same"", and a cold return "re-read".
  it('says neither policy, tie nor rewrite', async () => {
    const text = said(await demoScreen());

    expect({ drawn: text.includes(BARS), said: text.match(/\b(?:polic(?:y|ies)|ties?|rewrit\w*)\b/g) }).toEqual({ drawn: true, said: null });
  });
});

describe('the sample behind What-if', () => {
  it('has a 1-hour option that saves at least 10% of what was paid', async () => {
    const { winner } = compareOptions((await replayOfDemo()).replay);

    expect(['mainOn1h', 'subagentsOn1h', 'all1h']).toContain(winner?.option.id);
    expect(winner?.share ?? 0).toBeGreaterThanOrEqual(0.1);
  });

  const lengths: { length: string; over: number; upTo: number }[] = [
    { length: 'shorter than 5 minutes', over: 0, upTo: 5 * MIN - 1 },
    { length: 'between 5 minutes and 1 hour', over: 5 * MIN, upTo: 60 * MIN - 1 },
    { length: 'longer than 1 hour', over: 60 * MIN, upTo: Number.POSITIVE_INFINITY },
  ];

  it.each(lengths)('keeps breaks $length', async ({ over, upTo }) => {
    const { breaks } = (await replayOfDemo()).replay;

    expect(breaks.filter(({ durationMs }) => durationMs > over && durationMs <= upTo).length).toBeGreaterThanOrEqual(1);
  });

  it("keeps a late return in Home's last 7 days", async () => {
    const { app } = await demoApp(start);

    const { week } = await getJson<WeekResponse>(app, '/api/week');

    expect(week.cold).toBeGreaterThanOrEqual(1);
  });

  // Read 2 minutes after startup: the sample's S2 has about 1 minute of its window left at startup and S1 all 5
  // (demoStory.test.ts), and a session that went cold up to 28 minutes before startup is still on Live.
  it('keeps a warm and a cold session on Live', async () => {
    const { app } = await demoApp(start);
    const now = start + 2 * MIN;
    vi.setSystemTime(now);

    const { cards, justCold } = await liveOf(app);

    const ends = [...cards, ...justCold].map((card) => card.expiresAt);
    expect({ warm: ends.some((end) => end > now), cold: ends.some((end) => end <= now) }).toEqual({ warm: true, cold: true });
  });
});

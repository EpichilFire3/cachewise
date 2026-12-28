import type { QueryKey } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResponse, WeekResponse } from '../server/app';
import { EarlyChange } from '../ui/components/EarlyChange';
import { RequestTimeline } from '../ui/components/RequestTimeline';
import { guideHeadingId, parseRoute, type Route } from '../ui/lib/route';
import { Guide } from '../ui/screens/Guide';
import { Home } from '../ui/screens/Home';
import { Shell } from '../ui/Shell';
import { responseOf } from './continueFixtures';
import { elementsNamed } from './controlRig';
import { closeDemos, demoApp } from './demoRig';
import { homeOver } from './homeMarkup';
import { DEFINITION, headings, noLogsReplay, replayOf, weekOfHome, WHY } from './homeRig';
import { getJson, removeTempDirs, T0 } from './jsonl';
import { LIVE_NOW, liveOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded, textIn, withoutPopovers } from './screens';
import { NOW } from './shellFixtures';
import { screenData } from './shellScreens';
import { said } from './statementText';
import { attrOf, classesIn, elementAt, elementOf, hides } from './theme';

// Spec ui-declutter-and-cache-actions Behaviour 1, 25, 32, 69 and 70: how many words Home and the Guide show in the demo,
// the words neither uses, and what the Guide and the other screens leave to Home. Text is lower case (statementText.ts).

afterEach(async () => {
  await closeDemos();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** What stays of an element a sighted reader does not see whole: of a closed disclosure its summary; null when it is seen whole. */
function restOf(openTag: string, whole: string): string | null {
  const el = elementOf(openTag);
  if (el.tag === 'details' && !el.attrs.includes('open')) return /<summary\b[\s\S]*?<\/summary>/.exec(whole)?.[0] ?? '';
  // An element that is only aria-hidden is seen.
  const isUnseen = ['title', 'desc', 'pre'].includes(el.tag) || hides({ ...el, attrs: el.attrs.filter((name) => name !== 'aria-hidden') });
  return isUnseen ? '' : null;
}

/** The spec's visible words: the text in its default state, "leaving out closed disclosures, code blocks, the rail and tooltip text". */
function visibleText(markup: string): string {
  const shown = withoutPopovers(markup);
  let out = '';
  let from = 0;
  for (const m of shown.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)) {
    const at = m.index ?? 0;
    if (at < from) continue;
    const whole = elementAt(shown, at);
    const rest = restOf(m[0], whole);
    if (rest === null) continue;
    out += shown.slice(from, at) + rest;
    from = at + whole.length;
  }
  return said(out + shown.slice(from));
}

const countWords = (text: string): number => text.split(/\s+/).filter((part) => /[\p{L}\p{N}]/u.test(part)).length;

/** The screen over what the demo's own server answers, without the rail; the clock stands still at the demo's start. */
async function inDemo(screen: ReactElement): Promise<string> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(LIVE_NOW);
  const { app } = await demoApp(LIVE_NOW);
  const data: [QueryKey, unknown][] = [
    [['live'], await liveOf(app)],
    [['replay'], await getJson<ReplayResponse>(app, '/api/replay')],
    [['week'], await getJson<WeekResponse>(app, '/api/week')],
  ];
  return renderSeeded(data, screen, LIVE_NOW);
}

const SAMPLE = 'this is sample data. run cachewise without --demo to connect.';

describe('the visible words in the demo', () => {
  // The parts from the top to the end are held too, so that the count is of a whole screen.
  it('are 240 or fewer on Home', async () => {
    const text = visibleText(await inDemo(createElement(Home, {})));

    expect({ missing: [WHY, DEFINITION, 'back late', 'your last 7 days', SAMPLE].filter((part) => !text.includes(part)), over: Math.max(0, countWords(text) - 240) }).toEqual({ missing: [], over: 0 });
  });

  it('are 500 or fewer on the Guide', async () => {
    const text = visibleText(await inDemo(createElement(Guide, {})));

    expect({ missing: ['the three states', 'what you can do', 'screens', 'glossary', 'advanced'].filter((part) => !text.includes(part)), over: Math.max(0, countWords(text) - 500) }).toEqual({
      missing: [],
      over: 0,
    });
  });
});

describe('Home in the demo', () => {
  it('holds no snippet and no way to Setup in the demo', async () => {
    const markup = await inDemo(createElement(Home, {}));

    expect({ sample: said(markup).includes(SAMPLE), blocks: elementsNamed(markup, ['pre']).length, file: markup.includes('settings.json'), setup: markup.includes('href="#/setup"') }).toEqual({
      sample: true,
      blocks: 0,
      file: false,
      setup: false,
    });
  });
});

const guide = (replay: ReplayResponse = replayOf()): string => renderSeeded([[['replay'], replay]], createElement(Guide, {}), NOW);

describe('the retired words', () => {
  // Behaviour 1's list of what no screen says.
  const RETIRED = /\b(?:rewrit\w*|prefix(?:es)?|wake costs?|exposure|hosted sessions?|stale shelf|away gaps?|near miss(?:es)?|ceilings?|not saved|read from scratch|polic(?:y|ies)|ties?|verdicts?)\b/gi;

  const screens: { name: string; markup: () => string; drawn: string }[] = [
    { name: 'the Guide over a history', markup: () => guide(), drawn: 'Glossary' },
    { name: 'the Guide with no logs', markup: () => guide(noLogsReplay()), drawn: 'Glossary' },
    { name: 'Home with no logs', markup: () => homeOver(noLogsReplay()), drawn: 'Warm or cold' },
    { name: 'Home with every return in time', markup: () => homeOver(replayOf(), weekOfHome({ returns: 4 })), drawn: 'None came back late.' },
  ];

  it.each(screens)('are not on $name', ({ markup, drawn }) => {
    const text = textIn(markup());

    expect({ drawn: text.includes(drawn), retired: text.match(RETIRED) ?? [] }).toEqual({ drawn: true, retired: [] });
  });
});

describe('the cache explainer', () => {
  // Behaviour 25: "rendered on one screen only ...: the cache explainer, which is the why, the definition sentence, the
  // diagram and the "Warm or cold" panel (Home)".
  const EXPLAINER = [WHY, DEFINITION, 'warm: only what is new is read', 'cold: the whole conversation is read again', 'back in time', 'back late'];

  const screens: { name: string; route: Route }[] = [
    { name: 'Guide', route: { name: 'guide' } },
    { name: 'Live', route: { name: 'live' } },
    { name: 'Continue', route: { name: 'continue' } },
    { name: 'What-if', route: { name: 'replay' } },
    { name: 'Settings', route: { name: 'settings' } },
    { name: 'Setup', route: { name: 'setup' } },
  ];

  it.each(screens)('is not repeated on $name', async ({ route }) => {
    const data: [QueryKey, unknown][] = [...(await screenData()), [['continue'], responseOf([])]];
    const markup = renderSeeded(data, createElement(Shell, { route }), NOW);

    expect({ titles: headings(markup).filter((h) => h.level === 'h1').length, repeated: EXPLAINER.filter((part) => said(markup).includes(part)) }).toEqual({ titles: 1, repeated: [] });
  });
});

describe('the Guide', () => {
  // Behaviour 25: "The Guide's glossary entry for Cache is one line that links to Home".
  it('links to Home from its entry for Cache', () => {
    const entries = [...guide().matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>[\s\S]*?<\/dd>/g)];
    const cache = entries.find((m) => said(m[1] ?? '') === 'cache')?.[0] ?? '';

    expect(elementsNamed(cache, ['a']).map(({ open }) => parseRoute(attrOf(open, 'href') ?? '').name)).toEqual(['home']);
  });

  // Behaviour 69: "a closed disclosure "Advanced" holding why the start of a conversation matters and the request timeline".
  // Each drawing is known by the classes its component gives it.
  it('holds the early change and the request timeline in Advanced', () => {
    const early = classesIn(renderToStaticMarkup(createElement(EarlyChange, { tokens: 100_000, changedAt: 4 })));
    const timeline = classesIn(renderToStaticMarkup(createElement(RequestTimeline, { requests: [{ ts: T0, window: '5m' }, { ts: T0 + MIN, window: '5m' }] })));
    const markup = guide();
    const advanced = elementsNamed(markup.slice(markup.indexOf(` id="${guideHeadingId('advanced')}"`)), ['details'])[0]?.whole ?? '';
    const held = classesIn(advanced);

    expect({ early: early.length > 0 && early.every((name) => held.includes(name)), timeline: timeline.length > 0 && held.includes(timeline[0] ?? '') }).toEqual({ early: true, timeline: true });
  });

  // Behaviour 70: it "does not restate a Settings label"; the switches of Notifications.
  it('names no switch of Settings', () => {
    const text = said(guide());

    expect({ drawn: text.includes('glossary'), labels: ['warn me before the cache goes cold', 'instant updates', 'alert on unexpected re-reads'].filter((label) => text.includes(label)) }).toEqual({ drawn: true, labels: [] });
  });
});

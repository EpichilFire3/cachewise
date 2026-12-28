import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SettingsResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import { Settings } from '../ui/screens/Settings';
import { Setup } from '../ui/screens/Setup';
import { closeDemos, demoApp } from './demoRig';
import { getJson, removeTempDirs } from './jsonl';
import { fakeNotification, liveOf } from './liveFixtures';
import { renderSeeded, textIn } from './screens';
import { inDemo, NO_WINDOWS, saving, sectionHeadings, settingsMarkup, visibleMarkup, WINDOWS } from './settingsRig';
import { doneState, liveState } from './setupRig';
import { NOW } from './shellFixtures';
import { said } from './statementText';

// Spec ui-declutter-and-cache-actions Behaviour 1, 33 and 64: how many words Settings shows in the demo, how many the
// instruction of Setup's second step has, and the retired words neither screen uses. Words are those seen before
// anything is opened (settingsRig.ts visibleMarkup).

afterEach(async () => {
  await closeDemos();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** The words of a text: its parts between spaces that hold a letter or a digit. */
const countWords = (text: string): number => text.split(/\s+/).filter((part) => /[\p{L}\p{N}]/u.test(part)).length;

const setupMarkup = (live: LiveResponse): string => renderSeeded([[['live'], live]], createElement(Setup), NOW);

describe('the words of Settings in the demo', () => {
  /** Settings over what the demo's own server answers, the demo starting and the screen drawn at `start`. */
  async function demoSettings(start: number): Promise<string> {
    const { app } = await demoApp(start);
    const live = await liveOf(app);
    const settings = await getJson<SettingsResponse>(app, '/api/settings');
    fakeNotification('granted');
    return renderSeeded(
      [
        [['live'], live],
        [['live', 'windows'], WINDOWS],
        [['settings'], settings],
      ],
      createElement(Settings),
      start,
    );
  }

  it('are at most 300', async () => {
    // The clock stands still at the demo's start, as in demoMode.test.ts.
    vi.useFakeTimers({ toFake: ['Date'] });
    const markup = visibleMarkup(await demoSettings(Date.now()));

    expect({ sections: sectionHeadings(markup).length, atMost300: countWords(textIn(markup)) <= 300 }).toEqual({ sections: 5, atMost300: true });
  });
});

describe('the instruction of step two', () => {
  // What is not instruction: the title, the code block and its header, the badge, the chip and the paste line.
  const REST = [
    /get a warning before the cache goes cold/,
    /~\/\.claude\/settings\.json/g,
    /requires claude code \d+(?:\.\d+)*\+/,
    /not connected/,
    /cachewise never writes this file; you paste it\./,
  ];

  it('has at most 30 words', () => {
    const markup = visibleMarkup(setupMarkup(liveState()));
    const step = markup.slice(markup.search(/get a warning before the cache goes cold/i));
    const text = said(step.replace(/<pre\b[\s\S]*?<\/pre>/g, ' ').replace(/<button\b[\s\S]*?<\/button>/g, ' '));

    const words = countWords(REST.reduce((left, part) => left.replace(part, ' '), text));

    expect({ some: words > 0, atMost30: words <= 30 }).toEqual({ some: true, atMost30: true });
  });
});

describe('the retired words', () => {
  const RETIRED = /\b(?:rewrite\w*|prefix(?:es)?|wake costs?|exposure|hosted sessions?|stale shelf|away gaps?|near miss(?:es)?|ceiling|not saved|read from scratch|polic(?:y|ies)|ties?|verdicts?)\b/gi;

  const screens: { screen: string; title: string; markup: () => string | Promise<string> }[] = [
    { screen: 'Settings', title: 'Notifications', markup: () => settingsMarkup() },
    { screen: 'Settings in the demo', title: 'Notifications', markup: () => settingsMarkup({ change: inDemo }) },
    { screen: 'Settings with Windows chosen and unavailable', title: 'Notifications', markup: () => settingsMarkup({ windows: NO_WINDOWS, change: saving({ notifyChannel: 'windows' }) }) },
    { screen: 'Setup before any report', title: 'Connect Claude Code', markup: () => setupMarkup(liveState()) },
    { screen: 'Setup with both steps connected', title: 'Connect Claude Code', markup: () => setupMarkup(doneState()) },
    { screen: 'Setup in the demo', title: 'Connect Claude Code', markup: () => setupMarkup(inDemo(liveState())) },
  ];

  it.each(screens)('are not on $screen', async ({ title, markup }) => {
    const text = textIn(await markup());

    expect({ drawn: text.includes(title), retired: text.match(RETIRED) ?? [] }).toEqual({ drawn: true, retired: [] });
  });
});

import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveCard as Card } from '../core/live';
import type { ContinueResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import { LiveCard } from '../ui/components/LiveCard';
import { Live } from '../ui/screens/Live';
import { Shell } from '../ui/Shell';
import { responseOf } from './continueFixtures';
import { closeDemos, demoApp } from './demoRig';
import { headings } from './homeRig';
import { HOUR, removeTempDirs, SEC, T0 } from './jsonl';
import { LIVE_NOW, liveOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded, textIn } from './screens';
import { visibleMarkup } from './settingsRig';
import { cardAt, live, liveResponse, NOW, WAITING } from './shellFixtures';
import { said } from './statementText';

// Spec ui-declutter Behaviour 1, 40 and 41 (ticket #98): how many words Live's intro and a demo card show before anything
// is opened, and the retired words the screen does not use. A word holds a letter or a digit, as in settingsWords.test.ts.

afterEach(async () => {
  await closeDemos();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const countWords = (text: string): number => text.split(/\s+/).filter((part) => /[\p{L}\p{N}]/u.test(part)).length;

// No session is known to have run in VS Code, so a card's Reopen has its Terminal form once this is served.
const NO_SESSIONS: [string[], ContinueResponse] = [['continue'], responseOf([])];

const liveMarkup = (response: LiveResponse): string => renderSeeded([[['live'], response], NO_SESSIONS], createElement(Live), NOW);

// Behaviour 8's line and its link, which every screen with a dollar figure carries once: not words of the intro.
const COSTS_LINE = 'Costs are estimates at API prices. How costs are estimated';

describe('the intro of Live', () => {
  it('has at most 12 visible words between the page title and the next heading', () => {
    const markup = visibleMarkup(renderSeeded([[['live'], liveResponse([WAITING])], NO_SESSIONS], createElement(Shell, { route: { name: 'live' } }), NOW));
    const all = headings(markup);
    const title = all.findIndex(({ level }) => level === 'h1');
    const intro = markup.slice(all[title]?.to ?? 0, all[title + 1]?.from ?? markup.length);

    expect({ titled: title >= 0, says: said(intro).includes('reply before it reaches zero.'), atMost12: countWords(textIn(intro).replace(COSTS_LINE, '')) <= 12 }).toEqual({ titled: true, says: true, atMost12: true });
  });
});

describe('the words of a demo card with its disclosure closed', () => {
  // The two sessions of the demo that wait for the person have 5-minute windows: Warm at the start, Cold 10 minutes later.
  const states: { state: string; after: number; opens: string }[] = [
    { state: 'Warm', after: 0, opens: 'warm until' },
    { state: 'Cold', after: 10 * MIN, opens: 'cold since' },
  ];

  it.each(states)('are 30 or fewer on every $state card under the Terminal choice', async ({ after, opens }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(LIVE_NOW);
    const { app } = await demoApp(LIVE_NOW);
    const waiting = (await liveOf(app)).cards.filter((card) => card.state === 'waiting');

    const cards = waiting.map((card) => textIn(visibleMarkup(renderSeeded([NO_SESSIONS], createElement(LiveCard, { card }), LIVE_NOW + after))));

    // The resume command shows that Reopen has its Terminal form.
    const drawn = cards.filter((text) => text.toLowerCase().includes(opens) && text.includes('--resume'));
    expect({ drawn: drawn.length, over: cards.filter((text) => countWords(text) > 30) }).toEqual({ drawn: 2, over: [] });
  });
});

describe('the retired words', () => {
  // Behaviour 1's list of what no screen says.
  const RETIRED = /\b(?:rewrite\w*|prefix(?:es)?|wake costs?|exposure|hosted sessions?|stale shelf|away gaps?|near miss(?:es)?|ceilings?|not saved|read from scratch|polic(?:y|ies)|ties?|verdicts?)\b/gi;

  const DIFFERING: Card['statusLine'] = {
    ttl: '5m',
    warm: true,
    expiresAt: T0 + HOUR,
    requests: 12,
    misses: 3,
    lastMissAt: T0 + 30 * SEC,
    lastMissCause: 'tools_changed',
    missCauses: [{ cause: 'tools_changed', count: 3 }],
    at: T0 + MIN,
  };

  const screens: { name: string; response: LiveResponse }[] = [
    { name: 'with a Warm card', response: liveResponse([WAITING]) },
    { name: 'with a Working card', response: liveResponse([cardAt('tool_use', NOW)]) },
    { name: 'with a warning pending and a reading that differs', response: liveResponse([{ ...WAITING, notifyDue: T0 + 8 * MIN, statusLine: DIFFERING }]) },
    { name: 'with a card whose model has no price', response: liveResponse([{ ...WAITING, wake: null }]) },
    { name: 'with a card that just went cold', response: liveResponse([], [{ ...live('sess-cold', 'Kilo'), state: 'cold', lastTs: T0 - HOUR, expiresAt: T0 }]) },
    { name: 'with no card', response: liveResponse([]) },
  ];

  it.each(screens)('are not on Live $name, tooltips read too', ({ response }) => {
    const text = textIn(liveMarkup(response));

    expect({ drawn: text.includes('Sessions with a running clock.'), retired: text.match(RETIRED) ?? [] }).toEqual({ drawn: true, retired: [] });
  });
});

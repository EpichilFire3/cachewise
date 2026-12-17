import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_MONEY, type Money } from '../core/pricing';
import { NO_INPUTS } from '../core/sessions';
import type { SessionsResponse, SessionSummary } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import { Live } from '../ui/screens/Live';
import { HOUR, T0 } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { NO_REWRITES } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';
import { liveResponse } from './shellFixtures';

// Spec ui-revision Behaviour 22: Live with no live session shows the 5 most recent sessions, each with its session
// name, project name, cost and when its cache went cold ("cold since Thu 11 Dec 14:05": weekday, day, month and
// 24-hour time without seconds, Addendum 1 Behaviour 37), each linking to its session page, and a link to the
// Guide; with fewer than 5 it shows those there are. Live is rendered with GET /api/live (no card) and
// GET /api/sessions seeded under ['live'] and ['sessions'] (ledger Ruling 1). The sessions are served out of
// recency order (Ruling 2); an entry runs from its session link to the next session's link (Ruling 3). The local
// time zone is UTC: T0 is Sat 5 Dec 2026, 10:00.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** Every past session's cache went cold by now. */
const LATER = T0 + 10 * HOUR;

interface Past {
  id: string;
  title: string;
  project: string;
  cost: number;
  /** Hours after T0 the session started; its cache went cold 65 minutes after that. */
  hour: number;
}

/** Seven past sessions, oldest first: past-1 went cold at 11:05, past-7 at 17:05. */
const PAST: Past[] = [
  { id: 'past-1', title: 'Alpha', project: 'jsonrag', cost: 1.11, hour: 0 },
  { id: 'past-2', title: 'Bravo', project: 'kiln', cost: 2.22, hour: 1 },
  { id: 'past-3', title: 'Charlie', project: 'lumen', cost: 3.33, hour: 2 },
  { id: 'past-4', title: 'Delta', project: 'mosaic', cost: 4.44, hour: 3 },
  { id: 'past-5', title: 'Echo', project: 'nimbus', cost: 5.55, hour: 4 },
  { id: 'past-6', title: 'Foxtrot', project: 'orbit', cost: 6.66, hour: 5 },
  { id: 'past-7', title: 'Golf', project: 'pylon', cost: 7.77, hour: 6 },
];

/** The order GET /api/sessions serves them in: not by recency. */
const SERVED = ['past-4', 'past-1', 'past-7', 'past-2', 'past-6', 'past-3', 'past-5'];

function summary(past: Past): SessionSummary {
  const cost: Money = { point: past.cost, low: past.cost, high: past.cost };
  const startTs = T0 + past.hour * HOUR;
  return {
    id: past.id,
    project: past.project,
    projectPath: `/home/u/${past.project}`,
    title: past.title,
    startTs,
    forkedFrom: null,
    coldSince: startTs + 65 * MIN,
    requestCount: 2,
    subagentCount: 0,
    cost,
    unpriced: 0,
    ownCost: cost,
    checkedDates: ['2026-11-30'],
    inputs: NO_INPUTS,
  };
}

/** GET /api/sessions holding the oldest `n` past sessions, served in SERVED order. */
function sessionsOf(n: number): SessionsResponse {
  const held = PAST.slice(0, n);
  const sessions = SERVED.flatMap((id) => held.filter((past) => past.id === id)).map(summary);
  return { logDir: '/logs', found: true, sessions, totals: { cost: NO_MONEY, unpriced: 0, inputs: NO_INPUTS, rewrites: NO_REWRITES } };
}

function liveMarkup(n: number): string {
  const live: LiveResponse = { ...liveResponse([]), now: LATER };
  return renderSeeded(
    [
      [['live'], live],
      [['sessions'], sessionsOf(n)],
    ],
    createElement(Live),
    LATER,
  );
}

/** The distinct session pages linked, sorted. */
function sessionLinks(markup: string): string[] {
  return [...new Set([...markup.matchAll(/href="(#\/sessions\/[^"]*)"/g)].map((m) => m[1] ?? ''))].sort();
}

/** The text of one session's entry: from its first link to the first link of another session. */
function entryText(markup: string, id: string): string {
  const links = [...markup.matchAll(/href="#\/sessions\/([^"]*)"/g)].map((m) => ({ id: m[1] ?? '', at: m.index ?? 0 }));
  const first = links.findIndex((link) => link.id === id);
  const own = links[first];
  if (own === undefined) return '';
  const next = links.slice(first).find((link) => link.id !== id);
  return textOf(markup.slice(markup.lastIndexOf('<', own.at), next === undefined ? markup.length : markup.lastIndexOf('<', next.at)));
}

describe('Live with no live session', () => {
  const counts: { n: number; links: string[] }[] = [
    { n: 1, links: ['#/sessions/past-1'] },
    { n: 3, links: ['#/sessions/past-1', '#/sessions/past-2', '#/sessions/past-3'] },
    { n: 5, links: ['#/sessions/past-1', '#/sessions/past-2', '#/sessions/past-3', '#/sessions/past-4', '#/sessions/past-5'] },
    { n: 6, links: ['#/sessions/past-2', '#/sessions/past-3', '#/sessions/past-4', '#/sessions/past-5', '#/sessions/past-6'] },
    { n: 7, links: ['#/sessions/past-3', '#/sessions/past-4', '#/sessions/past-5', '#/sessions/past-6', '#/sessions/past-7'] },
  ];

  it.each(counts)('links the $links.length most recent sessions given $n past sessions', ({ n, links }) => {
    expect(sessionLinks(liveMarkup(n))).toEqual(links);
  });

  // Behaviour 22 and 37: "cold since Thu 11 Dec 14:05", no seconds after the time.
  const entries: { id: string; name: string; project: string; cost: string; coldSince: RegExp }[] = [
    { id: 'past-3', name: 'charlie', project: 'lumen', cost: '3.33', coldSince: /cold since sat 5 dec 13:05(?![:\d])/ },
    { id: 'past-4', name: 'delta', project: 'mosaic', cost: '4.44', coldSince: /cold since sat 5 dec 14:05(?![:\d])/ },
    { id: 'past-5', name: 'echo', project: 'nimbus', cost: '5.55', coldSince: /cold since sat 5 dec 15:05(?![:\d])/ },
    { id: 'past-6', name: 'foxtrot', project: 'orbit', cost: '6.66', coldSince: /cold since sat 5 dec 16:05(?![:\d])/ },
    { id: 'past-7', name: 'golf', project: 'pylon', cost: '7.77', coldSince: /cold since sat 5 dec 17:05(?![:\d])/ },
  ];

  it.each(entries)('shows $id with its name, project, cost and cold since', ({ id, name, project, cost, coldSince }) => {
    const text = entryText(liveMarkup(7), id);

    expect({ name: text.includes(name), project: text.includes(project), cost: text.includes(cost), coldSince: coldSince.test(text) }).toEqual({
      name: true,
      project: true,
      cost: true,
      coldSince: true,
    });
  });

  it('links to the Guide beside the recent sessions', () => {
    expect(liveMarkup(7)).toMatch(/<a\b[^>]*href="#\/guide(\/[a-z-]+)?"/);
  });
});

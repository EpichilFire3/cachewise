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

// Spec L1 Behaviour 29 (ticket #82): "The list of recent sessions no longer exists." The earlier list of the
// 5 most recent sessions under the no-live-session panel (ui-revision Behaviour 22) is replaced: with logs and
// no live card, Live links no session page and names none of the past sessions, and shows the panel headed
// "No live session" with its Continue link (#/continue) and Home link (#/). Live is rendered with GET /api/live
// (no card, no just-cold card) and GET /api/sessions seeded under ['live'] and ['sessions']. The local time
// zone is UTC: T0 is Sat 5 Dec 2026, 10:00.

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

const SESSIONS: SessionsResponse = {
  logDir: '/logs',
  found: true,
  sessions: PAST.map(summary),
  totals: { cost: NO_MONEY, unpriced: 0, inputs: NO_INPUTS, rewrites: NO_REWRITES },
};

function liveMarkup(): string {
  const live: LiveResponse = { ...liveResponse([]), now: LATER };
  return renderSeeded(
    [
      [['live'], live],
      [['sessions'], SESSIONS],
    ],
    createElement(Live),
    LATER,
  );
}

/** The distinct session pages linked, sorted. */
function sessionLinks(markup: string): string[] {
  return [...new Set([...markup.matchAll(/href="(#\/sessions\/[^"]*)"/g)].map((m) => m[1] ?? ''))].sort();
}

describe('Live with logs and no live session', () => {
  it('draws no list of recent sessions', () => {
    const markup = liveMarkup();
    const text = textOf(markup);

    expect({ links: sessionLinks(markup), named: PAST.map((past) => past.title.toLowerCase()).filter((title) => text.includes(title)) }).toEqual({
      links: [],
      named: [],
    });
  });

  it('shows the panel headed No live session with its Continue and Home links', () => {
    const markup = liveMarkup();
    const headed = [...markup.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/g)].some((m) => textOf(m[1] ?? '').trim() === 'no live session');

    expect({ headed, continue: /<a\b[^>]*href="#\/continue"/.test(markup), home: /<a\b[^>]*href="#\/"/.test(markup) }).toEqual({
      headed: true,
      continue: true,
      home: true,
    });
  });
});

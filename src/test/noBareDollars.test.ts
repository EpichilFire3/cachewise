import type { QueryKey } from '@tanstack/react-query';
import type { Hono } from 'hono';
import { createElement, type ReactElement, useState } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ReplayResponse, SessionDetailResponse, SessionsResponse, SettingsResponse } from '../server/app';
import type { WindowsStatus } from '../server/windowsNotify';
import type { Route } from '../ui/lib/route';
import type { Mode } from './chartTipsRig';
import { closeDemos, demoApp } from './demoRig';
import { settle } from './detailsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { elementsIn } from './fakePage';
import { detailPath, getJson } from './jsonl';
import { fakeNotification, liveOf } from './liveFixtures';
import { hasEqualEnds, holdsDollars, isBare, type Piece, piecesOn, tipsOn } from './moneyScan';

// Spec e2-tokens-first Behaviour 24 and Failure 30 on the whole demo: the demo is started, every screen is drawn
// in the Shell from what the app's own API serves, in Regular and in Accessible, and each sentence, cell,
// popover, printed working and chart tip (moneyScan.ts) is read. The scan runs once, before the tests, and
// nothing changes what it read. No figure of the sample is asserted.

/** The scan hovers every drawn element of every chart, on every session's page. */
const SCAN_MS = 180_000;

const MODES: { mode: Mode }[] = [{ mode: 'regular' }, { mode: 'accessible' }];

interface Screen {
  name: string;
  route: Route;
}

interface Found extends Piece {
  screen: string;
}

const found: Record<Mode, Found[]> = { regular: [], accessible: [] };

/** Every query the screens read, answered by the demo's API, and every screen: the session page once for each session. */
async function demoPages(app: Hono): Promise<{ screens: Screen[]; data: [QueryKey, unknown][] }> {
  const sessions = await getJson<SessionsResponse>(app, '/api/sessions');
  const ids = sessions.sessions.map((session) => session.id);
  const details = await Promise.all(ids.map(async (id): Promise<[QueryKey, unknown]> => [['sessions', id], await getJson<SessionDetailResponse>(app, detailPath(id))]));
  return {
    screens: [
      { name: 'Live', route: { name: 'live' } },
      { name: 'Sessions', route: { name: 'sessions' } },
      ...ids.map((id): Screen => ({ name: 'Session detail', route: { name: 'session', id } })),
      { name: 'Replay', route: { name: 'replay' } },
      { name: 'Settings', route: { name: 'settings' } },
      { name: 'Guide', route: { name: 'guide' } },
      { name: 'Concept', route: { name: 'concept' } },
      { name: 'Concept, the Continue screen', route: { name: 'concept', beat: 'continue' } },
      { name: 'Not found', route: { name: 'notFound' } },
    ],
    data: [
      [['live'], await liveOf(app)],
      [['live', 'windows'], await getJson<WindowsStatus>(app, '/api/live/windows')],
      [['sessions'], sessions],
      ...details,
      [['replay'], await getJson<ReplayResponse>(app, '/api/replay')],
      [['settings'], await getJson<SettingsResponse>(app, '/api/settings')],
    ],
  };
}

/** Opens every list that is cut at its cap. */
async function showAll(page: ModePage): Promise<void> {
  const closed = (): number => elementsIn(page.root).filter((e) => e.nodeName === 'BUTTON' && /show all/i.test(e.textContent)).length;
  for (let left = closed(); left > 0; left--) if (closed() > 0) await page.pressSaying('show all');
}

/** The Shell in the mode, taken from screen to screen as a change of the fragment does, with every piece read on each. */
async function scan(mode: Mode, screens: Screen[], data: [QueryKey, unknown][], now: number): Promise<Found[]> {
  const address: { set: (route: Route) => void } = { set: () => undefined };
  fakeNotification('granted');
  const page = await openMode(
    { kind: 'working', mode },
    async () => {
      const { Shell } = await import('../ui/Shell');
      function Address(): ReactElement {
        const [route, setRoute] = useState<Route>({ name: 'notFound' });
        address.set = setRoute;
        return createElement(Shell, { route });
      }
      return createElement(Address);
    },
    now,
    data,
  );
  const pieces: Found[] = [];
  try {
    for (const { name, route } of screens) {
      address.set(route);
      await settle();
      await showAll(page);
      const read = [...piecesOn(page.root), ...(await tipsOn(page.root))];
      pieces.push(...read.map((piece) => ({ ...piece, screen: name })));
    }
  } finally {
    await page.unmount();
  }
  return pieces;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const start = Date.now();
  const { app } = await demoApp(start);
  const { screens, data } = await demoPages(app);
  for (const { mode } of MODES) found[mode] = await scan(mode, screens, data, start);
}, SCAN_MS);

afterAll(async () => {
  await closeDemos();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The pieces the test objects to, each once, named by screen and kind. */
const named = (pieces: Found[]): string[] => [...new Set(pieces.map((piece) => `${piece.screen}, ${piece.kind}: ${piece.text}`))];

describe('the demo scan', () => {
  // Without these the tests below would pass on screens that drew nothing.
  it.each(MODES)('reads dollar figures on every screen with costs in $mode', ({ mode }) => {
    const priced = new Set(found[mode].filter(holdsDollars).map((piece) => piece.screen));

    expect(['Live', 'Sessions', 'Session detail', 'Replay', 'Settings', 'Guide'].filter((name) => !priced.has(name))).toEqual([]);
  });

  const kinds: { mode: Mode; kinds: Piece['kind'][] }[] = [
    { mode: 'regular', kinds: ['sentence', 'cell', 'popover', 'tip'] },
    { mode: 'accessible', kinds: ['sentence', 'cell', 'working'] },
  ];

  it.each(kinds)('reads dollar figures in every one of $kinds in $mode', ({ mode, kinds: expected }) => {
    const read = new Set(found[mode].filter(holdsDollars).map((piece) => piece.kind));

    expect(expected.filter((kind) => !read.has(kind))).toEqual([]);
  });
});

describe('every screen of the demo', () => {
  it.each(MODES)('shows no dollar figure without a token figure in $mode', ({ mode }) => {
    expect(named(found[mode].filter(isBare))).toEqual([]);
  });

  it.each(MODES)('shows no dollar range with equal ends in $mode', ({ mode }) => {
    expect(named(found[mode].filter(hasEqualEnds))).toEqual([]);
  });

  // Failure 30, looked for where a cost is stated: a live card's state and the plan usage button have seconds and shares of their own.
  it.each(MODES)('states no waiting time in seconds beside a cost in $mode', ({ mode }) => {
    const waits = found[mode].filter((piece) => holdsDollars(piece) && /\bwait/i.test(piece.text) && /\d\s?(?:s|secs?|seconds?)\b/i.test(piece.text));

    expect(named(waits)).toEqual([]);
  });

  it.each(MODES)('states no share of a plan limit beside a cost in $mode', ({ mode }) => {
    const shares = found[mode].filter((piece) => holdsDollars(piece) && /\d\s?(?:%|percent)/i.test(piece.text) && /\b(?:plan|quota|allowance)\b/i.test(piece.text));

    expect(named(shares)).toEqual([]);
  });
});

import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import type { HookReplay, HookRow } from '../core/hook';
import type { Money } from '../core/pricing';
import { replayHistory } from '../core/replay';
import type { ReplayResponse, SessionDetailResponse, SettingsResponse } from '../server/app';
import type { WindowsStatus } from '../server/windowsNotify';
import type { Route } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { getJson, loadFixture, T0 } from './jsonl';
import { fakeNotification, SESSION_ID } from './liveFixtures';
import { MIN, PREFIX, PRICES, req, session } from './replayFixtures';
import { renderSeeded } from './screens';
import { served } from './servedReplay';
import { liveResponse, NOW, THREE } from './shellFixtures';
import { attrOf, elementOf } from './theme';
import { sessionsResponse, view } from './themeScreens';

// The Shell on each route with every query a screen reads already seeded, so each screen draws its
// figures, its tables and the rail's "Live now" group of three sessions; and the keyboard stops of
// rendered markup. Callers restore real timers, unstub globals (the browser's Notification is faked
// granted for the Settings screen) and remove the temporary log folder in their own afterEach.

const point = (value: number): Money => ({ point: value, low: value, high: value });

const ROW: HookRow = {
  minutes: 10,
  current: true,
  notifies: 123,
  perDay: 6,
  nearMisses: { count: 41, money: point(17.75), tokens: 2_300_000, pricedTokens: 2_300_000 },
  ceiling: { count: 72, money: point(45.93), tokens: 5_100_000, pricedTokens: 5_100_000 },
  backInTime: 38,
  neverResumed: 13,
};

/** One row of the notify hook's replay, at the current M of 10. */
export const HOOK: HookReplay = { gaps: 200, unpricedGaps: 0, rows: [ROW], inputs: { prices: {}, days: 1 } };

const WINDOWS: WindowsStatus = {
  available: true,
  hasEntry: false,
  hasIcon: false,
  entry: 'HKCU:\\Software\\Example\\entry-qx7',
  iconPath: null,
  removeCommand: 'Remove-Both-qx7',
};

export const SCREENS: { name: string; route: Route }[] = [
  { name: 'Live', route: { name: 'live' } },
  { name: 'Sessions', route: { name: 'sessions' } },
  { name: 'Session detail', route: { name: 'session', id: SESSION_ID } },
  { name: 'Replay', route: { name: 'replay' } },
  { name: 'Settings', route: { name: 'settings' } },
  { name: 'Guide', route: { name: 'guide' } },
  { name: 'Not found', route: { name: 'notFound' } },
];

/** Every query the screens read, keyed as they read them; the browser's Notification is faked granted. */
export async function screenData(): Promise<[QueryKey, unknown][]> {
  fakeNotification('granted');
  const loaded = await loadFixture({});
  const settings: SettingsResponse = { ...(await getJson<SettingsResponse>(loaded.app, '/api/settings')), hook: HOOK };
  const replay: ReplayResponse = {
    logDir: '/logs',
    found: true,
    replay: served(replayHistory([session([req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + 12 * MIN, { read: PREFIX })])], PRICES)),
  };
  const detail: SessionDetailResponse = { ...view, notifies: [] };
  return [
    [['live'], liveResponse(THREE)],
    [['live', 'windows'], WINDOWS],
    [['sessions'], sessionsResponse()],
    [['sessions', SESSION_ID], detail],
    [['replay'], replay],
    [['settings'], settings],
  ];
}

/** The Shell's markup on the route, every screen's data seeded and the clock pinned at NOW. */
export async function shellScreen(route: Route): Promise<string> {
  return renderSeeded(await screenData(), createElement(Shell, { route }), NOW);
}

/** Whether a keyboard's Tab stops on the element this opening tag starts. */
function takesFocus(openTag: string): boolean {
  const tag = elementOf(openTag).tag;
  const tabindex = attrOf(openTag, 'tabindex');
  const disabled = attrOf(openTag, 'disabled') !== undefined;
  if (tabindex !== undefined) return !tabindex.trim().startsWith('-');
  if (tag === 'a') return attrOf(openTag, 'href') !== undefined;
  if (tag === 'input') return attrOf(openTag, 'type') !== 'hidden' && !disabled;
  return ['button', 'select', 'textarea'].includes(tag) && !disabled;
}

/** The opening tags a keyboard's Tab stops on, in document order, with where each starts. */
export function keyboardStops(markup: string): { tag: string; index: number }[] {
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].filter((m) => takesFocus(m[0])).map((m) => ({ tag: m[0], index: m.index ?? 0 }));
}

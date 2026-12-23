import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type HookRecord, type LiveCard } from '../core/live';
import type { Money } from '../core/pricing';
import { NO_INPUTS } from '../core/sessions';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import type { LiveSettings as Settings } from '../server/liveSettings';
import { Live } from '../ui/screens/Live';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, fakeNotification, liveReq, liveSession, SESSION_ID, textOf, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';
import { NO_REWRITES } from './rewriteTotalsFixtures';

// Spec Behaviour 23 ("With none, it shows "no live session""), Behaviour 30 and 31 (fired and missed
// notifies listed in the session timeline from the hook log: "missed: server not running", "not
// delivered: no tab open") and Behaviour 32 (a refused notification permission: Settings says so).
// The screens read their data through React Query; each test seeds the query keys the bundle names
// and renders the screen to markup. The clock the screens tick from is pinned. The browser's
// Notification is the declared external boundary and is faked for the Settings tests (Ruling 12).

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const NOW = T0 + 2 * MIN;

function render(client: QueryClient, screen: ReactElement): string {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, screen));
}

const SNIPPET = JSON.stringify({
  hooks: {
    Stop: [{ hooks: [{ type: 'command', command: 'true' }] }],
    UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'true' }] }],
  },
});

const SNIPPET_POWERSHELL = JSON.stringify({
  hooks: {
    Stop: [{ hooks: [{ type: 'command', command: 'exit 0' }] }],
    UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'exit 0' }] }],
  },
});

const STATUS_LINE_SNIPPET = JSON.stringify({ statusLine: { type: 'command', command: 'true' } });

const HOOK_ON: Settings = { hookRoute: false, notifyOn: true, notifyBeforeMinutes: 10, notifyChannel: 'browser', rewriteAlerts: true, notifyOnSince: T0 - MIN };

function liveResponse(cards: LiveCard[], settings: Settings = HOOK_ON): LiveResponse {
  return {
    logDir: '/logs',
    found: true,
    now: NOW,
    cards,
    justCold: [],
    settings,
    receipts: { startedAt: T0, hook: null, statusLine: null, firstHookAt: null, firstStatusLineAt: null },
    hookSnippet: SNIPPET,
    hookSnippetPowerShell: SNIPPET_POWERSHELL,
    statusLineSnippet: STATUS_LINE_SNIPPET,
  };
}

function seededLive(response: LiveResponse): QueryClient {
  const client = new QueryClient();
  client.setQueryData(['live'], response);
  return client;
}

/** A session that ended its turn at T0 after a 1-hour write. */
function waitingView() {
  return liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);
}

describe('Live screen', () => {
  // Behaviour 23 quotes "no live session".
  it('reads no live session when no session is live', () => {
    const client = seededLive(liveResponse([]));

    expect(textOf(render(client, createElement(Live)))).toContain('no live session');
  });

  it('does not read no live session while a session is live', () => {
    const cards = buildLiveCards([waitingView()], { [SESSION_ID]: NOW - MIN }, ctxAt(NOW));
    const client = seededLive(liveResponse(cards));

    expect(textOf(render(client, createElement(Live)))).not.toContain('no live session');
  });
});

describe('LiveSettings screen', () => {
  // Behaviour 32: "If the user refuses, Settings says so". The wording is not quoted, so the refusal is
  // observed as a change in what Settings shows against the same settings with permission granted (Ruling 14).
  it('says so in Settings when the user refused notification permission', () => {
    fakeNotification('granted');
    const granted = textOf(render(seededLive(liveResponse([])), createElement(LiveSettings)));
    fakeNotification('denied');

    const denied = textOf(render(seededLive(liveResponse([])), createElement(LiveSettings)));

    expect(denied).not.toBe(granted);
  });
});

const view = waitingView();

/** A cost from a verified price entry: the point figure, low equal to high (Behaviour 11). */
function verified(point: number): Money {
  return { point, low: point, high: point };
}

// Behaviour 11: a cost from an unverified entry is a band from 0.8x to 1.25x of the point figure.
// Points chosen so both ends are whole cents: 0.20 -> 0.16 to 0.25, 0.60 -> 0.48 to 0.75.
const UNVERIFIED_NOW: Money = { point: 0.2, low: 0.16, high: 0.25 };
const UNVERIFIED_COLD: Money = { point: 0.6, low: 0.48, high: 0.75 };

function record(
  kind: HookRecord['kind'],
  delivered: boolean | null,
  tabOpen: boolean | null,
  wakeNow: Money = verified(0.03),
  wakeCold: Money = verified(0.6),
): HookRecord {
  return { kind, sessionId: SESSION_ID, awayStart: T0, dueAt: T0 + 10 * MIN, at: T0 + 30 * MIN, delivered, tabOpen, wakeNow, wakeCold };
}

function seededDetail(notifies: HookRecord[]): QueryClient {
  const detail: SessionDetailResponse = { ...view, notifies };
  const sessions: SessionsResponse = {
    logDir: '/logs',
    found: true,
    sessions: [
      {
        id: view.id,
        project: view.project,
        projectPath: view.projectPath,
        title: null,
        startTs: view.startTs,
        requestCount: view.requestCount,
        subagentCount: 0,
        cost: view.cost,
        unpriced: view.unpriced,
        ownCost: view.cost,
        checkedDates: ['2026-11-30'],
        inputs: NO_INPUTS,
        forkedFrom: null,
        coldSince: null,
      },
    ],
    totals: { cost: view.cost, unpriced: view.unpriced, inputs: NO_INPUTS, rewrites: NO_REWRITES },
  };
  const client = new QueryClient();
  client.setQueryData(['sessions', SESSION_ID], detail);
  client.setQueryData(['sessions'], sessions);
  return client;
}

function timeline(client: QueryClient): string {
  return textOf(render(client, createElement(SessionDetail, { id: SESSION_ID })));
}

describe('SessionDetail notify lines', () => {
  // Behaviour 30 quotes "missed: server not running"; Behaviour 31 lists every missed notify in the timeline.
  it('lists a notify that came due while the server was down as missed: server not running', () => {
    const client = seededDetail([record('missed', null, null)]);

    expect(timeline(client)).toContain('missed: server not running');
  });

  // Behaviour 31 quotes "not delivered: no tab open".
  it('lists a fired notify with no tab open as not delivered: no tab open', () => {
    const client = seededDetail([record('fired', false, false)]);

    expect(timeline(client)).toContain('not delivered: no tab open');
  });

  // As ruled: a tab open that did not show the notification (permission refused) records "not delivered";
  // a tab was open, so the line does not say there was none (Ruling 20).
  it('lists a fired notify an open tab did not show as not delivered, not as no tab open', () => {
    const client = seededDetail([record('fired', false, true)]);

    const text = timeline(client);

    expect(text).toContain('not delivered');
    expect(text).not.toContain('no tab open');
  });

  it('does not list a fired notify shown in an open tab as not delivered', () => {
    const client = seededDetail([record('fired', true, true)]);

    expect(timeline(client)).not.toContain('not delivered');
  });

  // Behaviour 25: the wake costs are priced with requirement 11's band; Behaviour 11: a verified entry
  // is shown as the point figure.
  it('shows the wake costs of a fired notify priced from a verified entry as the point figures', () => {
    const client = seededDetail([record('fired', true, true)]);

    const text = timeline(client);

    expect(text).toContain('0.03');
    expect(text).toContain('0.60');
  });

  // Behaviour 11: an unverified entry is shown as a band from 0.8x to 1.25x of the point figure.
  it('shows both ends of the band for the wake costs of a fired notify priced from an unverified entry', () => {
    const client = seededDetail([record('fired', true, true, UNVERIFIED_NOW, UNVERIFIED_COLD)]);

    const text = timeline(client);

    expect(text).toContain('0.16');
    expect(text).toContain('0.25');
    expect(text).toContain('0.48');
    expect(text).toContain('0.75');
  });
});

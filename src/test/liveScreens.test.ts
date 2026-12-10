import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type HookRecord, type LiveCard } from '../core/live';
import { NO_INPUTS } from '../core/sessions';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import type { LiveSettings as Settings } from '../server/liveSettings';
import { keys } from '../ui/api/history';
import { Live } from '../ui/screens/Live';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, SESSION_ID, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';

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

/** The text a reader sees: React's text-node comments dropped, tags as spaces, whitespace collapsed, lower case. */
function textOf(markup: string): string {
  return markup
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

const SNIPPET = JSON.stringify({
  hooks: {
    Stop: [{ hooks: [{ type: 'command', command: 'true' }] }],
    UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'true' }] }],
  },
});

const HOOK_ON: Settings = { hookRoute: false, notifyOn: true, notifyMinutes: 10, notifyOnSince: T0 - MIN };

function liveResponse(cards: LiveCard[], settings: Settings = HOOK_ON): LiveResponse {
  return { logDir: '/logs', found: true, now: NOW, cards, settings, hookSnippet: SNIPPET };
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

/** Installs a fake browser Notification holding the given permission. */
function fakeNotification(permission: NotificationPermission): void {
  class FakeNotification {
    static permission: NotificationPermission = permission;
    static requestPermission(): Promise<NotificationPermission> {
      return Promise.resolve(FakeNotification.permission);
    }
    onclick: ((event: unknown) => void) | null = null;
    onclose: ((event: unknown) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    onshow: ((event: unknown) => void) | null = null;
    readonly title: string;
    readonly body: string;
    constructor(title: string, options?: NotificationOptions) {
      this.title = title;
      this.body = options?.body ?? '';
    }
    close(): void {
      return undefined;
    }
  }
  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('window', globalThis);
}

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

function record(kind: HookRecord['kind'], delivered: boolean | null): HookRecord {
  return { kind, sessionId: SESSION_ID, awayStart: T0, dueAt: T0 + 10 * MIN, at: T0 + 30 * MIN, delivered, wakeNow: 0.03, wakeCold: 0.6 };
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
        startTs: view.startTs,
        requestCount: view.requestCount,
        subagentCount: 0,
        cost: view.cost,
        unpriced: view.unpriced,
        ownCost: view.cost,
        checkedDates: ['2026-11-30'],
        inputs: NO_INPUTS,
      },
    ],
    totals: { cost: view.cost, unpriced: view.unpriced, inputs: NO_INPUTS },
  };
  const client = new QueryClient();
  client.setQueryData(keys.session(SESSION_ID), detail);
  client.setQueryData(keys.sessions, sessions);
  return client;
}

function timeline(client: QueryClient): string {
  return textOf(render(client, createElement(SessionDetail, { id: SESSION_ID, onBack: () => undefined })));
}

describe('SessionDetail notify lines', () => {
  // Behaviour 30 quotes "missed: server not running"; Behaviour 31 lists every missed notify in the timeline.
  it('lists a notify that came due while the server was down as missed: server not running', () => {
    const client = seededDetail([record('missed', null)]);

    expect(timeline(client)).toContain('missed: server not running');
  });

  // Behaviour 31 quotes "not delivered: no tab open".
  it('lists a fired notify with no tab open as not delivered: no tab open', () => {
    const client = seededDetail([record('fired', false)]);

    expect(timeline(client)).toContain('not delivered: no tab open');
  });

  it('does not list a fired notify shown in an open tab as not delivered', () => {
    const client = seededDetail([record('fired', true)]);

    expect(timeline(client)).not.toContain('not delivered');
  });
});

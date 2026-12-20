import { createElement, Fragment, type ReactElement, useState } from 'react';
import { vi } from 'vitest';
import type { Receipts } from '../core/statusLine';
import type { WeekResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import type { LiveSettings } from '../server/liveSettings';
import type { WindowsStatus } from '../server/windowsNotify';
import type { Route } from '../ui/lib/route';
import { fakeClockAndFrames, stubMotion } from './conceptRig';
import { settle } from './detailsRig';
import { type ModePage, openMode } from './displayModeRig';
import { elementsIn, FakeElement } from './fakePage';
import { replayOf, weekOfHome } from './homeRig';
import { T0 } from './jsonl';
import { fakeNotification } from './liveFixtures';
import { MIN } from './replayFixtures';
import { liveResponse, NOW } from './shellFixtures';
import { said } from './statementText';

// Home, Settings or the whole Shell on the fake page of displayModeRig.ts, beside the live stream hook as the
// app runs them. Faked at their boundaries: the clock, the browser's Notification, the event stream and the
// server, which answers the live state, takes a change of the settings (and then sends the new state to the open
// page, as the real one does) and answers the week and the replay. The caller unmounts its pages, then calls
// restoreStorage, unstubs the globals and restores real timers in its own afterEach.

/** A snippet as the server sends one: several lines, quotes, markup characters and a word longer than a phone is wide. */
const snippet = (key: string, marker: string): string =>
  JSON.stringify({ [key]: { type: 'command', command: `${marker} "a  b" <c> & 'd' ${'x'.repeat(120)}` } }, null, 2);

export const STATUS_LINE_SNIPPET = snippet('statusLine', 'status-line-form-qx7');
export const HOOK_SNIPPET = snippet('hooks', 'posix-form-qx7');
export const POWERSHELL_SNIPPET = snippet('hooks', 'ps-form-qx7');

/** With TZ at UTC: the server started at 09:50, the first posts came at 09:55 and 09:57, a later one at 10:01. */
const STARTED = T0 - 10 * MIN;
export const STATUS_LINE_AT = T0 - 5 * MIN;
export const HOOK_AT = T0 - 3 * MIN;
export const LATER = T0 + MIN;

interface Posted {
  /** When the last post came; the first one unless said. */
  last?: number;
  /** Whether the log folder holds the last post's session. */
  known?: boolean;
}

/** The status line route after its first post. */
export function statusLinePosted({ last = STATUS_LINE_AT, known = true }: Posted = {}): Partial<Receipts> {
  return {
    firstStatusLineAt: STATUS_LINE_AT,
    statusLine: { at: last, sessionId: 'sess-1', sessionName: known ? 'Alpha study' : null, outcome: known ? 'kept' : 'no such session' },
  };
}

/** The hook route after its first post. */
export function hookPosted({ last = HOOK_AT, known = true }: Posted = {}): Partial<Receipts> {
  return {
    firstHookAt: HOOK_AT,
    hook: { at: last, sessionId: 'sess-1', sessionName: known ? 'Alpha study' : null, outcome: known ? 'read early' : 'no such session' },
  };
}

/** GET /api/live before any post, the notification and the hook route off, unless the parts given say otherwise. */
export function liveState(receipts: Partial<Receipts> = {}, settings: Partial<LiveSettings> = {}): LiveResponse {
  const base = liveResponse([]);
  return {
    ...base,
    settings: { ...base.settings, notifyOn: false, hookRoute: false, notifyChannel: 'browser', ...settings },
    receipts: { startedAt: STARTED, hook: null, statusLine: null, firstHookAt: null, firstStatusLineAt: null, ...receipts },
    statusLineSnippet: STATUS_LINE_SNIPPET,
    hookSnippet: HOOK_SNIPPET,
    hookSnippetPowerShell: POWERSHELL_SNIPPET,
  };
}

/** Both routes posted to and the notification on; the hook route setting off, which setup does not need. */
export const doneState = (receipts: Partial<Receipts> = {}, settings: Partial<LiveSettings> = {}): LiveResponse =>
  liveState({ ...statusLinePosted(), ...hookPosted(), ...receipts }, { notifyOn: true, ...settings });

const WINDOWS: WindowsStatus = { available: true, hasEntry: false, hasIcon: false, entry: 'HKCU:\\Software\\Example\\entry-qx7', iconPath: null, removeCommand: 'Remove-Both-qx7' };

export interface SetupOptions {
  /** Home alone by default; a route draws the whole Shell. */
  screen?: 'home' | 'settings' | Route;
  live?: LiveResponse | 'fails' | 'waits';
  week?: WeekResponse | 'fails';
  /** Whether the server can save a change of the settings. */
  saves?: boolean;
  /** The browser's answer on notifications before any request; `lacks`: it has none. */
  permission?: NotificationPermission | 'lacks';
  /** What the person answers when asked. */
  answer?: NotificationPermission;
}

export interface SetupPage {
  page: ModePage;
  /** Sends this live state down the event stream; the server answers with it from then on. */
  push: (live: LiveResponse) => Promise<void>;
  /** Clicks the first button whose text holds the phrase. */
  press: (phrase: string) => Promise<void>;
  /** Clicks the Copy button that stands nearest the snippet. */
  copy: (text: string) => Promise<void>;
  /** Draws the Shell on another route, as a change of the address does. */
  go: (route: Route) => Promise<void>;
  /** The settings the server holds. */
  settings: () => LiveSettings;
}

/** Runs the timers React Query delivers its notices on, and lets React draw. */
async function drain(): Promise<void> {
  for (let turn = 0; turn < 5; turn++) {
    await vi.advanceTimersByTimeAsync(10);
    await settle();
  }
}

/** The innermost element whose whole text is the snippet. */
export function snippetElement(page: ModePage, text: string): FakeElement {
  const found = elementsIn(page.root).filter((e) => e.textContent.trim() === text).at(-1);
  if (found === undefined) throw new Error('no element shows the snippet whole');
  return found;
}

/** The snippet's own Copy button: the first one after the snippet in document order. Several snippets share an ancestor, so no ancestor's first button will do. */
function copyButton(page: ModePage, text: string): FakeElement {
  const shown = snippetElement(page, text);
  const all = elementsIn(page.root);
  const button = all.slice(all.indexOf(shown) + 1).find((e) => e.nodeName === 'BUTTON' && /\bcopy\b/i.test(e.textContent) && !shown.contains(e));
  if (button === undefined) throw new Error('no Copy button follows the snippet');
  return button;
}

const failed = (): Response => Response.json({ error: 'qx7' }, { status: 500 });

export async function openSetup({
  screen = 'home',
  live = liveState(),
  week = weekOfHome(),
  saves = true,
  permission = 'granted',
  answer = 'granted',
}: SetupOptions = {}): Promise<SetupPage> {
  const server = { live };
  const address: { set: (route: Route) => void } = { set: () => undefined };
  const streams = new Set<EventTarget>();

  class FakeStream extends EventTarget {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSED = 2;
    readonly CONNECTING = 0;
    readonly OPEN = 1;
    readonly CLOSED = 2;
    readonly url: string;
    readonly withCredentials = false;
    readyState = 1;
    onopen: null = null;
    onmessage: null = null;
    onerror: null = null;
    constructor(url: string | URL) {
      super();
      this.url = String(url);
      streams.add(this);
    }
    close(): void {
      this.readyState = 2;
      streams.delete(this);
    }
  }

  /** The event carries the live state without its three snippets. */
  function send({ logDir, demo, found, now, cards, settings, receipts }: LiveResponse): void {
    const data = JSON.stringify({ logDir, demo, found, now, cards, settings, receipts });
    for (const stream of [...streams]) stream.dispatchEvent(new MessageEvent('live', { data }));
  }

  function save(body: string): Response {
    if (!saves || typeof server.live === 'string') return failed();
    const next: LiveResponse = { ...server.live, settings: { ...server.live.settings, ...(JSON.parse(body) as Partial<LiveSettings>) } };
    server.live = next;
    setTimeout(() => send(next), 1);
    return Response.json(next.settings);
  }

  function answerTo(input: unknown, init?: RequestInit): Promise<Response> {
    const path = String(input);
    if (path.endsWith('/api/live/settings') && init?.method === 'PUT') return Promise.resolve(save(String(init.body)));
    if (path.endsWith('/api/live/windows')) return Promise.resolve(Response.json(WINDOWS));
    if (path.endsWith('/api/live')) {
      if (server.live === 'waits') return new Promise(() => undefined);
      return Promise.resolve(server.live === 'fails' ? failed() : Response.json(server.live));
    }
    if (path.endsWith('/api/week')) return Promise.resolve(week === 'fails' ? failed() : Response.json(week));
    if (path.endsWith('/api/replay')) return Promise.resolve(Response.json(replayOf()));
    return Promise.reject(new Error(`the stand-in server has no answer for ${path}`));
  }

  async function screenElement(): Promise<ReactElement> {
    if (screen === 'home') return createElement((await import('../ui/screens/Home')).Home);
    if (screen === 'settings') return createElement((await import('../ui/screens/LiveSettings')).LiveSettings);
    const start: Route = screen;
    const { Shell } = await import('../ui/Shell');
    function Address(): ReactElement {
      const [route, setRoute] = useState<Route>(start);
      address.set = setRoute;
      return createElement(Shell, { route });
    }
    return createElement(Address);
  }

  if (permission !== 'lacks') fakeNotification(permission, answer);
  const page = await openMode(
    { kind: 'working' },
    async () => {
      fakeClockAndFrames();
      stubMotion(false);
      vi.stubGlobal('EventSource', FakeStream);
      vi.stubGlobal('fetch', answerTo);
      const { useLiveStream } = await import('../ui/api/live');
      function Stream(): null {
        useLiveStream();
        return null;
      }
      return createElement(Fragment, null, createElement(Stream), await screenElement());
    },
    NOW,
  );
  await drain();

  return {
    page,
    push: async (next) => {
      if (streams.size === 0) throw new Error('no live event stream is open');
      server.live = next;
      send(next);
      await drain();
    },
    press: async (phrase) => {
      await page.pressSaying(phrase);
      await drain();
    },
    copy: async (text) => {
      const button = copyButton(page, text);
      button.focus();
      button.fire('click');
      await drain();
    },
    go: async (route) => {
      address.set(route);
      await drain();
    },
    settings: () => {
      if (typeof server.live === 'string') throw new Error('the server holds no live state');
      return server.live.settings;
    },
  };
}

export const SETUP = 'set up in two steps';
export const SECTIONS = ['cachewise', 'drag to see what a break costs', 'your last 7 days', SETUP, 'where to go next'];

/** Home's section headings with where each starts and ends in the markup, in document order. */
export function sectionHeadings(markup: string): { text: string; from: number; to: number }[] {
  return [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)]
    .map((m) => ({ text: said(m[2] ?? ''), from: m.index ?? 0, to: (m.index ?? 0) + m[0].length }))
    .filter((h) => SECTIONS.includes(h.text));
}

/** The markup between a Home section's heading and the next section's. */
export function sectionOf(markup: string, name: string): string {
  const all = sectionHeadings(markup);
  const at = all.findIndex((h) => h.text === name);
  const found = all[at];
  if (found === undefined) throw new Error(`Home has no section headed "${name}"`);
  return markup.slice(found.to, all[at + 1]?.from ?? markup.length);
}

/** The markup of the setup section. */
export const setupOf = ({ page }: SetupPage): string => sectionOf(page.markup(), SETUP);

/** The markup of step one and of step two, each from its own title on. */
export function stepsOf(opened: SetupPage): { one: string; two: string } {
  const section = setupOf(opened);
  const one = section.search(/put the clock in your status line/i);
  const two = section.search(/get told before the cache goes cold/i);
  if (one < 0 || two < one) throw new Error('the setup section does not show its two steps in order');
  return { one: section.slice(one, two), two: section.slice(two) };
}

const STATUS = /waiting for the first report since cachewise started at \d\d:\d\d|connected at \d\d:\d\d|nothing to connect in the demo/;

const statusIn = (step: string): string => STATUS.exec(said(step))?.[0] ?? 'no status';

/** The status each step reads. */
export function statusesOf(opened: SetupPage): { one: string; two: string } {
  const { one, two } = stepsOf(opened);
  return { one: statusIn(one), two: statusIn(two) };
}

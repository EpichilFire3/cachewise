import { createElement, Fragment, type ReactElement, useState } from 'react';
import { vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import type { LiveCard } from '../core/live';
import { NOW, responseOf } from './continueFixtures';
import { norm } from './detailsRig';
import { openMode } from './displayModeRig';
import { elementsIn, type FakeElement } from './fakePage';
import { liveResponse } from './shellFixtures';

// The Continue screen mounted on the fake page of displayModeRig.ts beside the live stream hook, as the app
// runs them, and worked as a person does. Faked at their boundaries: the clock, the clipboard, the server's
// answers to GET /api/continue and GET /api/live (every other request is refused) and the live event stream.
// The live answer has landed when openContinue returns: a snapshot is merged only into one that has. The caller
// closes its pages, then calls restoreStorage, unstubs the globals and restores real timers in its own afterEach.

export interface ContinuePage {
  root: FakeElement;
  markup: () => string;
  /** The text a reader sees, lower case. */
  text: () => string;
  /** How many times the list was asked for. */
  asked: () => number;
  /** The sessions the server answers with from now on, whatever its first answer was. */
  serve: (sessions: ContinueSession[]) => void;
  /** Sends a live snapshot holding these cards down the event stream. */
  push: (cards: LiveCard[]) => Promise<void>;
  /** Lets the clock run. */
  pass: (ms: number) => Promise<void>;
  /** Picks the choice with this label in the sort control. */
  sortBy: (label: string) => Promise<void>;
  /** Clicks the `nth` button (0 first) whose text holds the phrase. */
  press: (phrase: string, nth?: number) => Promise<void>;
  /** Takes the screen off the page and puts it back, the query cache kept. */
  leaveAndReturn: () => Promise<void>;
  /** The window becomes visible again. */
  refocus: () => Promise<void>;
  close: () => Promise<void>;
}

/** Runs the timers React Query delivers its notices on, and lets React draw in an immediate, which is left real. */
async function drain(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await vi.advanceTimersByTimeAsync(10);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** An EventSource stand-in that lists each open stream in `streams`, so the test can send events down it. */
export function fakeEventSource(streams: EventTarget[]) {
  return class FakeStream extends EventTarget {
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
      streams.push(this);
    }
    close(): void {
      this.readyState = 2;
      streams.splice(streams.indexOf(this), 1);
    }
  };
}

function pathOf(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.pathname;
  if (input instanceof Request) return new URL(input.url).pathname;
  return '';
}

/** The snapshot a 'live' event carries: a live response without its three snippets. */
function snapshotOf(cards: LiveCard[]): string {
  const { logDir, found, justCold, settings, receipts } = liveResponse(cards);
  return JSON.stringify({ logDir, found, now: NOW, cards, justCold, settings, receipts });
}

/** What the server answers until `serve` is called: the sessions, that no logs were found, or a server error. */
export type FirstAnswer = 'sessions' | 'noLogs' | 'error';

function answerOf(kind: FirstAnswer, sessions: ContinueSession[]): Response {
  if (kind === 'error') return new Response('Internal Server Error', { status: 500 });
  return Response.json(kind === 'noLogs' ? { ...responseOf([]), found: false } : responseOf(sessions));
}

export async function openContinue(
  sessions: ContinueSession[],
  mode: 'regular' | 'accessible' = 'regular',
  first: FirstAnswer = 'sessions',
): Promise<ContinuePage> {
  // `live` holds the cards of the last snapshot pushed, so a refetch of the live state agrees with the stream.
  const server: { sessions: ContinueSession[]; kind: FirstAnswer; asked: number; live: LiveCard[] } = { sessions, kind: first, asked: 0, live: [] };
  const streams: EventTarget[] = [];
  const screen: { show: (open: boolean) => void } = { show: () => undefined };
  const cache: { clear: () => void } = { clear: () => undefined };

  const FakeStream = fakeEventSource(streams);

  const build = async (): Promise<ReactElement> => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], now: NOW });
    vi.stubGlobal('EventSource', FakeStream);
    vi.stubGlobal('fetch', (input: unknown) => {
      const path = pathOf(input);
      if (path === '/api/live') return Promise.resolve(Response.json({ ...liveResponse(server.live), now: Date.now() }));
      if (path !== '/api/continue') return Promise.reject(new Error(`unhandled request: ${path}`));
      server.asked += 1;
      return Promise.resolve(answerOf(server.kind, server.sessions));
    });
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { setDisplayMode } = await import('../ui/lib/displayMode');
    const { useLiveStream } = await import('../ui/api/live');
    const { Continue } = await import('../ui/screens/Continue');
    if (mode === 'accessible') setDisplayMode('accessible');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    cache.clear = () => client.clear();
    function Stream(): null {
      useLiveStream();
      return null;
    }
    function Holder(): ReactElement | null {
      const [open, setOpen] = useState(true);
      screen.show = setOpen;
      return open ? createElement(Continue) : null;
    }
    return createElement(QueryClientProvider, { client }, createElement(Fragment, null, createElement(Stream), createElement(Holder)));
  };

  const page = await openMode({ kind: 'working' }, build, NOW);
  await drain();

  return {
    root: page.root,
    markup: page.markup,
    text: page.text,
    asked: () => server.asked,
    serve: (next) => {
      server.sessions = next;
      server.kind = 'sessions';
    },
    push: async (cards) => {
      const stream = streams[0];
      if (stream === undefined) throw new Error('no live event stream is open');
      server.live = cards;
      stream.dispatchEvent(new MessageEvent('live', { data: snapshotOf(cards) }));
      await drain();
    },
    pass: async (ms) => {
      await vi.advanceTimersByTimeAsync(ms);
      await drain();
    },
    sortBy: async (label) => {
      const select = elementsIn(page.root).find((e) => e.nodeName === 'SELECT');
      const options = select === undefined ? [] : elementsIn(select).filter((e) => e.nodeName === 'OPTION');
      const picked = options.find((option) => norm(option.textContent) === norm(label));
      if (select === undefined || picked === undefined) throw new Error(`the sort control offers no ${label}`);
      for (const option of options) option.selected = option === picked;
      select.value = picked.getAttribute('value') ?? picked.textContent;
      select.fire('change');
      await drain();
    },
    press: async (phrase, nth = 0) => {
      await page.pressSaying(phrase, nth);
      await drain();
    },
    leaveAndReturn: async () => {
      screen.show(false);
      await drain();
      screen.show(true);
      await drain();
    },
    refocus: async () => {
      globalThis.dispatchEvent(new Event('visibilitychange'));
      await drain();
    },
    close: async () => {
      // The screen's own client is cleared first, so the unmount waits out what that leaves behind.
      cache.clear();
      await page.unmount();
    },
  };
}

/** A navigator whose clipboard takes what is written; returns what it took. Reads are unhandled. */
export function clipboardTakes(): string[] {
  const written: string[] = [];
  stubClipboard((text) => {
    written.push(text);
    return Promise.resolve();
  });
  return written;
}

/** A navigator whose clipboard refuses every write. */
export function clipboardRefuses(): void {
  stubClipboard(() => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')));
}

/** A navigator with no clipboard, as a browser outside a secure context gives. */
export function noClipboard(): void {
  vi.stubGlobal('navigator', { userAgent: 'cachewise-test', language: 'en' });
}

function stubClipboard(writeText: (text: string) => Promise<void>): void {
  const unhandled = (): Promise<never> => Promise.reject(new Error('the fake clipboard answers writeText only'));
  const clipboard = {
    writeText,
    readText: unhandled,
    read: unhandled,
    write: unhandled,
    addEventListener: (): undefined => undefined,
    removeEventListener: (): undefined => undefined,
    dispatchEvent: (): boolean => false,
  };
  vi.stubGlobal('navigator', { userAgent: 'cachewise-test', language: 'en', clipboard });
}

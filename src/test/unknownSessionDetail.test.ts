import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider, type UseQueryResult } from '@tanstack/react-query';
import type { Hono } from 'hono';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { useSession } from '../ui/api/history';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { assistant, getJson, HOUR, humanPrompt, loadDirs, loadFixture, oneSession, removeTempDirs, SEC, T0, tempDir, type Loaded } from './jsonl';
import { textOf } from './liveFixtures';
import { firstOpenTag } from './theme';

// Ticket #22: a session detail opened for an id that is not in the history shows "No session with
// this id." under the title "Session not found" with one link, "All sessions" (spec ui-declutter-and-cache-actions
// Addendum 1, Behaviour 83), and the server's not-found answer is not tried again;
// the no-logs message stays for a log folder that was not found; other failures are still retried.
// The browser fetch is the only fake: for the not-found cases it forwards to the real app. The query
// client retries without delay and keeps a failed query failed on the screen's server render.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const SCREEN_NOW = T0 + HOUR;
const UNKNOWN_ID = 'made-up-session-id';

type Refetch = UseQueryResult<SessionDetailResponse, Error>['refetch'];

/** A query client with no delay between tries and no retry on mount. */
function browserClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retryDelay: 0, retryOnMount: false } } });
}

/** The browser fetch answered by the real app. */
function serveFrom(app: Hono): void {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => app.request(input, init));
}

/** The refetch of useSession(id)'s own query, captured from one server render of a component that calls it. */
function sessionQuery(client: QueryClient, id: string): Refetch {
  const captured: Refetch[] = [];
  function Probe(): null {
    captured.push(useSession(id).refetch);
    return null;
  }
  renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Probe)));
  const refetch = captured[0];
  if (refetch === undefined) throw new Error('the probe calling useSession did not render');
  return refetch;
}

/**
 * The Session detail screen for the id after its query has met the real app's answer. With 'loaded' the
 * history is seeded from the app; with 'loading' it is left unseeded, so GET /api/sessions is still loading.
 */
async function detailAfterAnswer(loaded: Loaded, id: string, history: 'loaded' | 'loading' = 'loaded'): Promise<string> {
  const client = browserClient();
  if (history === 'loaded') client.setQueryData(['sessions'], await getJson<SessionsResponse>(loaded.app, '/api/sessions'));
  serveFrom(loaded.app);
  await sessionQuery(client, id)();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SCREEN_NOW);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(SessionDetail, { id })));
}

/** A found history holding one session, sess-1. */
async function historyWithOneSession(): Promise<Loaded> {
  return loadFixture(oneSession(humanPrompt(T0), assistant({ id: 'msg_1', at: T0 + SEC })));
}

/** A log folder that does not exist, beside an existing home folder. */
async function missingLogFolder(): Promise<Loaded> {
  const root = await tempDir();
  const homeDir = join(root, 'home');
  await mkdir(homeDir, { recursive: true });
  return loadDirs({ logDir: join(root, 'logs'), homeDir });
}

describe('Session detail for an id not in the history', () => {
  // AC1.
  it('shows No session with this id.', async () => {
    const markup = await detailAfterAnswer(await historyWithOneSession(), UNKNOWN_ID);

    expect(textOf(markup)).toContain('no session with this id.');
  });

  // Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 83.
  it('is titled Session not found', async () => {
    const markup = await detailAfterAnswer(await historyWithOneSession(), UNKNOWN_ID);

    expect([...markup.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => textOf(m[1] ?? '').trim())).toEqual(['session not found']);
  });

  // Behaviour 83: 'and one link, "All sessions"'.
  it('shows one link, All sessions', async () => {
    const markup = await detailAfterAnswer(await historyWithOneSession(), UNKNOWN_ID);

    const links = [...markup.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)]
      .filter((m) => /\shref="[^"]*"/.test(firstOpenTag(m[0])))
      .map((m) => textOf(m[1] ?? '').trim());
    expect(links).toEqual(['all sessions']);
  });

  it('does not show No logs were found', async () => {
    const markup = await detailAfterAnswer(await historyWithOneSession(), UNKNOWN_ID);

    expect(textOf(markup)).not.toContain('no logs were found');
  });
});

describe('Session detail when the log folder is not found', () => {
  // AC3: the no-logs message, "No logs were found" with the folder that was checked, as today.
  it('shows No logs were found', async () => {
    const markup = await detailAfterAnswer(await missingLogFolder(), 'sess-1');

    expect(textOf(markup)).toContain('no logs were found');
  });

  it('names the log folder that was checked', async () => {
    const loaded = await missingLogFolder();

    const markup = await detailAfterAnswer(loaded, 'sess-1');

    expect(textOf(markup)).toContain(loaded.logDir.toLowerCase());
  });

  it('does not show No session with this id.', async () => {
    const markup = await detailAfterAnswer(await missingLogFolder(), 'sess-1');

    expect(textOf(markup)).not.toContain('no session with this id.');
  });
});

describe('Session detail when the session answers not found before the history has loaded', () => {
  // AC1 and Demo: "No session with this id." shows at once, so no error alert stands in the meantime;
  // while GET /api/sessions is still loading the screen keeps its loading paragraph.
  const cases: { name: string; loaded: () => Promise<Loaded>; id: string }[] = [
    { name: 'an id not in the history', loaded: historyWithOneSession, id: UNKNOWN_ID },
    { name: 'a log folder that is not found', loaded: missingLogFolder, id: 'sess-1' },
  ];

  it.each(cases)('shows the loading paragraph for $name', async ({ loaded, id }) => {
    const markup = await detailAfterAnswer(await loaded(), id, 'loading');

    expect(markup).toMatch(/<p\b[^>]*\srole="status"[^>]*>/);
  });

  it.each(cases)('shows no alert for $name', async ({ loaded, id }) => {
    const markup = await detailAfterAnswer(await loaded(), id, 'loading');

    expect(markup).not.toContain('role="alert"');
  });

  it.each(cases)('does not show Could not load session for $name', async ({ loaded, id }) => {
    const markup = await detailAfterAnswer(await loaded(), id, 'loading');

    expect(textOf(markup)).not.toContain('could not load session');
  });
});

describe('useSession retries', () => {
  // AC2: GET /api/sessions/:id answers 404 {"error":"session not found"} for an id not in the history.
  it('does not try the session query again when the server answers that the session does not exist', async () => {
    const loaded = await historyWithOneSession();
    serveFrom(loaded.app);
    const refetch = sessionQuery(browserClient(), UNKNOWN_ID);

    const result = await refetch();

    expect(result.failureCount).toBe(1);
  });

  // Out of scope: retrying other failures (a network error, a server error) is unchanged, three more tries.
  const otherFailures: { name: string; answer: () => Promise<Response> }[] = [
    {
      name: 'a server error',
      answer: async () => new Response(JSON.stringify({ error: 'boom' }), { status: 500, headers: { 'content-type': 'application/json' } }),
    },
    {
      name: 'a network error',
      answer: async () => {
        throw new TypeError('fetch failed');
      },
    },
  ];

  it.each(otherFailures)('tries the session query again three times after $name', async ({ answer }) => {
    vi.stubGlobal('fetch', answer);
    const refetch = sessionQuery(browserClient(), 'sess-1');

    const result = await refetch();

    expect(result.failureCount).toBe(4);
  });
});

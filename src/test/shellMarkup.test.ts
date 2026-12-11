import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard } from '../core/live';
import { replayHistory } from '../core/replay';
import { NO_INPUTS } from '../core/sessions';
import type { ReplayResponse, SessionsResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import type { LiveSettings as Settings } from '../server/liveSettings';
import { Histogram } from '../ui/components/Histogram';
import type { Route } from '../ui/lib/route';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Shell } from '../ui/Shell';
import { humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, textOf, WAKE_1H } from './liveFixtures';
import { MIN, PREFIX, PRICES, req, session } from './replayFixtures';

// Spec Behaviour 20 (the rail: the name "cachewise", the four screens as links in the order Live,
// Sessions, Replay, Settings, each addressed to its fragment, and a group headed "Live now"), 21 (the
// current screen's link alone carries aria-current="page"; Sessions on a session detail; none on not
// found), 22 (the group lists at most the first 8 live sessions in the live view's order, each by the
// name the Live screen shows, linked to "#/sessions/<id>", after a dot marked by its state; the same on
// every screen), 24 (the shell gives up the class name the header shared with the histogram's bars),
// Failure 29 ("No such page." and a link to "#/live"; the rail still shown), 30 (an id not in the
// history shows the session detail's own not-found message) and 34 (no live session, no live state
// yet, or a live state that cannot be read: no group, no heading, no loading line, no error).
// The shell renders from a route value with no browser present; its markup is read. The clock the
// screens tick from is pinned.

afterEach(() => {
  vi.useRealTimers();
});

const NOW = T0 + 2 * MIN;

function render(client: QueryClient, screen: ReactElement): string {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, screen));
}

function shell(client: QueryClient, route: Route): string {
  return render(client, createElement(Shell, { route }));
}

const SNIPPET = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'true' }] }] } });
const SETTINGS: Settings = { hookRoute: false, notifyOn: true, notifyMinutes: 10, notifyOnSince: T0 - MIN };

function liveResponse(cards: LiveCard[]): LiveResponse {
  return { logDir: '/logs', found: true, now: NOW, cards, settings: SETTINGS, hookSnippet: SNIPPET };
}

function seededLive(cards: LiveCard[]): QueryClient {
  const client = new QueryClient();
  client.setQueryData(['live'], liveResponse(cards));
  return client;
}

/** A client whose live query holds an error: the live state cannot be read (fetchQuery does not repeat a failed fetch). */
async function unreadableLive(): Promise<QueryClient> {
  const client = new QueryClient();
  await client.prefetchQuery({ queryKey: ['live'], queryFn: () => Promise.reject(new Error('the live state cannot be read')) });
  return client;
}

/** A live card built from one transcript; `stop` and `now` give it the working, waiting or cold state. */
function cardAt(stop: string, now: number): LiveCard {
  const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, stop)]);
  const [card] = buildLiveCards([view], { 'sess-1': now - MIN }, ctxAt(now));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

// The three states of liveCardMarkup.test.ts: a tool-use stop is working, an end-turn stop is waiting,
// and the same end-turn stop 61 minutes after a 1-hour write is cold.
const WORKING = cardAt('tool_use', NOW);
const WAITING = cardAt('end_turn', NOW);
const COLD = cardAt('end_turn', T0 + 61 * MIN);

/** A live session with its own id and title, in the state of `base`. */
function live(id: string, title: string, base: LiveCard = WAITING): LiveCard {
  return { ...base, sessionId: id, title };
}

/** `n` live sessions with ids live-01, live-02, ... in that order. */
function liveMany(n: number): LiveCard[] {
  return Array.from({ length: n }, (_, k) => live(`live-${String(k + 1).padStart(2, '0')}`, `Session ${k + 1}`));
}

const THREE = [live('live-a', 'Alpha'), live('live-b', 'Bravo'), live('live-c', 'Charlie')];
const THREE_LINKS = ['#/sessions/live-a', '#/sessions/live-b', '#/sessions/live-c'];

/** Every link addressed to a session's fragment, in document order. */
function sessionLinks(markup: string): string[] {
  return [...markup.matchAll(/href="(#\/sessions\/[^"]*)"/g)].map((m) => m[1] ?? '');
}

/** Every link addressed to a fragment that is not a session's, in document order. */
function screenLinks(markup: string): string[] {
  return [...markup.matchAll(/href="(#\/[^"]*)"/g)].map((m) => m[1] ?? '').filter((href) => !href.startsWith('#/sessions/'));
}

/** The fragments of the links that carry aria-current="page". */
function currentLinks(markup: string): string[] {
  return [...markup.matchAll(/<a\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => tag.includes('aria-current="page"'))
    .map((tag) => /href="([^"]*)"/.exec(tag)?.[1] ?? '');
}

/** Each session link with the text a reader sees inside it. */
function sessionEntries(markup: string): { href: string; text: string }[] {
  return [...markup.matchAll(/<a\b[^>]*href="(#\/sessions\/[^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({
    href: m[1] ?? '',
    text: textOf(m[2] ?? '').trim(),
  }));
}

/** Every class name the markup carries. */
function classNames(markup: string): string[] {
  return [...markup.matchAll(/\sclass="([^"]*)"/g)].flatMap((m) => (m[1] ?? '').split(/\s+/)).filter((c) => c !== '');
}

describe('Shell links', () => {
  it('holds the name cachewise', () => {
    expect(shell(new QueryClient(), { name: 'replay' })).toContain('cachewise');
  });

  // Behaviour 20: the order Live, Sessions, Replay, Settings, each addressed to its fragment.
  it('links the four screens in the order live, sessions, replay, settings', () => {
    expect(screenLinks(shell(new QueryClient(), { name: 'replay' }))).toEqual(['#/live', '#/sessions', '#/replay', '#/settings']);
  });

  // Behaviour 21: the link of the screen being shown, and no other.
  const currentRows: { what: string; route: Route; current: string[] }[] = [
    { what: 'the Replay route', route: { name: 'replay' }, current: ['#/replay'] },
    { what: 'the Live route', route: { name: 'live' }, current: ['#/live'] },
    { what: 'the Settings route', route: { name: 'settings' }, current: ['#/settings'] },
    { what: 'a session detail route', route: { name: 'session', id: 'sess-1' }, current: ['#/sessions'] },
    { what: 'the not-found route', route: { name: 'notFound' }, current: [] },
  ];

  it.each(currentRows)('marks $current as current from $what', ({ route, current }) => {
    expect(currentLinks(shell(new QueryClient(), route))).toEqual(current);
  });
});

describe('Shell screen', () => {
  // The Replay screen over a twelve-minute gap shows the fixed pings total 400,020 (tokenCounts.test.ts, Ruling 5 there).
  it('draws the Replay screen from the Replay route', () => {
    const client = new QueryClient();
    const replay = replayHistory([session([req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + 12 * MIN, { read: PREFIX })])], PRICES);
    const response: ReplayResponse = { logDir: '/logs', found: true, replay };
    client.setQueryData(['replay'], response);

    expect(textOf(shell(client, { name: 'replay' }))).toContain('400,020');
  });

  // Failure 29 quotes "No such page.".
  it('shows No such page. from the not-found route', () => {
    expect(shell(new QueryClient(), { name: 'notFound' })).toContain('No such page.');
  });

  // Failure 29: a link to "#/live" in the main column, and the rail's four links still shown.
  it('keeps the four screen links and adds a link to #/live from the not-found route', () => {
    const links = screenLinks(shell(new QueryClient(), { name: 'notFound' }));

    expect([...links].sort()).toEqual(['#/live', '#/live', '#/replay', '#/sessions', '#/settings']);
  });

  // Failure 30: the session detail's existing not-found message, not the shell's "No such page.". The
  // message is whatever SessionDetail itself draws for an id the history lacks (Ruling 3).
  it("shows the session detail's own message for a session id not in the history", async () => {
    const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);
    const sessions: SessionsResponse = {
      logDir: '/logs',
      found: true,
      sessions: [
        {
          id: view.id,
          project: view.project,
          title: null,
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
    const missing = 'no-such-session';
    const seed = async (): Promise<QueryClient> => {
      const client = new QueryClient();
      client.setQueryData(['sessions'], sessions);
      await client.prefetchQuery({ queryKey: ['sessions', missing], queryFn: () => Promise.reject(new Error('404')) });
      return client;
    };
    const own = textOf(render(await seed(), createElement(SessionDetail, { id: missing, onBack: () => undefined }))).trim();

    const text = textOf(shell(await seed(), { name: 'session', id: missing }));

    expect({ drawn: own.length > 0, own: text.includes(own), noSuchPage: text.includes('no such page.') }).toEqual({ drawn: true, own: true, noSuchPage: false });
  });

  // Behaviour 24: the class name the header shared with the histogram's bars stays with the histogram.
  it("carries no class name the histogram's elements carry", () => {
    const bars = [
      { label: '0-5', nonBusy: { value: 2, tip: 'a' }, busy: { value: 3, tip: 'b' } },
      { label: '5-10', nonBusy: { value: 4, tip: 'c' }, busy: { value: 1, tip: 'd' } },
    ];
    const chart = new Set(classNames(renderToStaticMarkup(createElement(Histogram, { title: 'Gaps', bars }))));

    const own = classNames(shell(new QueryClient(), { name: 'notFound' }));

    expect(own.filter((c) => chart.has(c))).toEqual([]);
  });
});

describe('Live now group', () => {
  it('is headed Live now with 3 live sessions', () => {
    expect(textOf(shell(seededLive(THREE), { name: 'replay' }))).toContain('live now');
  });

  // Behaviour 22: at most the first 8, in the order the live view supplies them.
  const countRows: { what: string; n: number; links: string[] }[] = [
    { what: '1 live session', n: 1, links: ['#/sessions/live-01'] },
    { what: '3 live sessions', n: 3, links: ['#/sessions/live-01', '#/sessions/live-02', '#/sessions/live-03'] },
    {
      what: '8 live sessions',
      n: 8,
      links: ['#/sessions/live-01', '#/sessions/live-02', '#/sessions/live-03', '#/sessions/live-04', '#/sessions/live-05', '#/sessions/live-06', '#/sessions/live-07', '#/sessions/live-08'],
    },
    {
      what: '9 live sessions',
      n: 9,
      links: ['#/sessions/live-01', '#/sessions/live-02', '#/sessions/live-03', '#/sessions/live-04', '#/sessions/live-05', '#/sessions/live-06', '#/sessions/live-07', '#/sessions/live-08'],
    },
    {
      what: '11 live sessions',
      n: 11,
      links: ['#/sessions/live-01', '#/sessions/live-02', '#/sessions/live-03', '#/sessions/live-04', '#/sessions/live-05', '#/sessions/live-06', '#/sessions/live-07', '#/sessions/live-08'],
    },
  ];

  it.each(countRows)('links $links.length sessions in the live order given $what', ({ n, links }) => {
    expect(sessionLinks(shell(seededLive(liveMany(n)), { name: 'replay' }))).toEqual(links);
  });

  // Behaviour 22: the same group on every screen, read from the one live state.
  const routeRows: { what: string; route: Route }[] = [
    { what: 'the Sessions route', route: { name: 'sessions' } },
    { what: 'the Replay route', route: { name: 'replay' } },
    { what: 'the Settings route', route: { name: 'settings' } },
  ];

  it.each(routeRows)('holds the same 3 links from $what', ({ route }) => {
    expect(sessionLinks(shell(seededLive(THREE), route))).toEqual(THREE_LINKS);
  });

  // Behaviour 22 and 52: a title names the session; an untitled session with no start is named by its project.
  it('shows each session by the name the Live screen shows', () => {
    const cards = [live('live-a', 'Alpha'), { ...WAITING, sessionId: 'live-z', title: null, startTs: null, project: 'proj-z' }, live('live-c', 'Charlie')];

    expect(sessionEntries(shell(seededLive(cards), { name: 'replay' }))).toEqual([
      { href: '#/sessions/live-a', text: expect.stringContaining('alpha') },
      { href: '#/sessions/live-z', text: expect.stringContaining('proj-z') },
      { href: '#/sessions/live-c', text: expect.stringContaining('charlie') },
    ]);
  });

  // Behaviour 18 and Failure 31: the link is the session's fragment, the id percent-encoded.
  it('addresses a session whose id holds a space to its percent-encoded fragment', () => {
    expect(sessionLinks(shell(seededLive([live('a b', 'Alpha')]), { name: 'replay' }))).toEqual(['#/sessions/a%20b']);
  });

  // Behaviour 22: each entry is preceded by a dot marked by its state (Ruling 2): entries of one state are
  // drawn alike once their id and name are set aside, and entries of the three states are drawn apart.
  it("marks each entry's dot with its session's state", () => {
    const cards = [live('s-a', 'Alpha', WORKING), live('s-b', 'Bravo', WORKING), live('s-c', 'Charlie', WAITING), live('s-d', 'Delta', COLD), live('s-e', 'Echo', WAITING)];
    const markup = shell(seededLive(cards), { name: 'replay' });
    const ends = [...markup.matchAll(/<a\b[^>]*href="#\/sessions\/[^"]*"[^>]*>[\s\S]*?<\/a>/g)].map((m) => (m.index ?? 0) + m[0].length);
    const entry = (k: number): string => {
      const card = cards[k];
      return markup
        .slice(ends[k - 1], ends[k])
        .replaceAll(card?.sessionId ?? '', 'ID')
        .replaceAll(card?.title ?? '', 'NAME');
    };

    expect({ entries: ends.length, waitingAlike: entry(2) === entry(4), statesApart: new Set([entry(1), entry(2), entry(3)]).size }).toEqual({
      entries: 5,
      waitingAlike: true,
      statesApart: 3,
    });
  });

  // Failure 34: no live session, no live state yet, and a live state that cannot be read.
  const absentRows: { what: string; client: () => Promise<QueryClient> }[] = [
    { what: 'no live session', client: () => Promise.resolve(seededLive([])) },
    { what: 'no live state yet', client: () => Promise.resolve(new QueryClient()) },
    { what: 'a live state that cannot be read', client: unreadableLive },
  ];

  it.each(absentRows)('leaves out the group and its heading given $what', async ({ client }) => {
    const markup = shell(await client(), { name: 'replay' });

    expect({ heading: textOf(markup).includes('live now'), links: sessionLinks(markup) }).toEqual({ heading: false, links: [] });
  });

  // Failure 34: no loading line and no error of the rail's own. With no live state yet, or one that
  // cannot be read, the shell draws exactly what it draws for a live state with no session (Ruling 4).
  const quietRows: { what: string; client: () => Promise<QueryClient> }[] = [
    { what: 'no live state yet', client: () => Promise.resolve(new QueryClient()) },
    { what: 'a live state that cannot be read', client: unreadableLive },
  ];

  it.each(quietRows)('shows no loading line or error in the rail given $what', async ({ client }) => {
    const empty = shell(seededLive([]), { name: 'replay' });

    const markup = shell(await client(), { name: 'replay' });

    expect(markup).toBe(empty);
  });

  // Failure 34 and Data flow, Live state to rail, step 2: a live state that cannot be read takes no group,
  // even when an earlier read succeeded. The live query holds the 3 sessions of a good first load and the
  // error of a failed refetch at once (React Query keeps the data and sets the error); the shell then draws
  // what it draws for a live state with no session (Ruling 4).
  it('leaves out the group, its heading and any loading line or error given a failed refetch after 3 live sessions', async () => {
    const client = seededLive(THREE);
    await client.prefetchQuery({ queryKey: ['live'], queryFn: () => Promise.reject(new Error('the live state cannot be read')) });
    const state = client.getQueryState(['live']);
    const empty = shell(seededLive([]), { name: 'replay' });

    const markup = shell(client, { name: 'replay' });

    expect({
      dataAndError: state?.data !== undefined && state.error !== null,
      heading: textOf(markup).includes('live now'),
      links: sessionLinks(markup),
      sameAsNoSession: markup === empty,
    }).toEqual({ dataAndError: true, heading: false, links: [], sameAsNoSession: true });
  });
});

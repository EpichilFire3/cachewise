import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveCard } from '../core/live';
import { replayHistory } from '../core/replay';
import { NO_INPUTS } from '../core/sessions';
import type { ReplayResponse, SessionsResponse } from '../server/app';
import { BreakDots } from '../ui/components/BreakDots';
import type { AxisDot } from '../ui/components/TimeAxis';
import type { Route } from '../ui/lib/route';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Shell } from '../ui/Shell';
import { humanPrompt, SEC, T0 } from './jsonl';
import { liveReq, liveSession, textOf, WAKE_1H } from './liveFixtures';
import { MIN, PREFIX, PRICES, req, session } from './replayFixtures';
import { NO_REWRITES } from './rewriteTotalsFixtures';
import { cardAt, live, liveResponse, NOW, THREE, WAITING } from './shellFixtures';

// Spec Behaviour 20 (the rail: the name "cachewise", the screens as links, each addressed to its
// fragment, and a group headed "Live now"; ticket #94 sets the seven items and their order), 21 (the current screen's link alone carries aria-current="page"; ticket #75 marks Continue on
// All sessions and on a session detail; none on not found), 22 (the group lists at most the first 8 live sessions in the live view's order, each by the
// name the Live screen shows, marked by its state; ticket #94 links it to "#/live" with its countdown; the same
// on every screen), 24 (the shell carries no class name a chart's elements carry),
// Failure 29 ("No such page." and a link to "#/live"; the rail still shown), 30 (an id not in the
// history shows the session detail's own not-found message) and 34 (no live session, no live state
// yet, or a live state that cannot be read: no group, no heading, no loading line, no error).
// The shell renders from a route value with no browser present; its markup is read. The clock the
// screens tick from is pinned.

afterEach(() => {
  vi.useRealTimers();
});

function render(client: QueryClient, screen: ReactElement): string {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, screen));
}

function shell(client: QueryClient, route: Route): string {
  return render(client, createElement(Shell, { route }));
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

// The three states of liveCardMarkup.test.ts: a tool-use stop is working, an end-turn stop is waiting
// (WAITING, from shellFixtures.ts), and the same end-turn stop 61 minutes after a 1-hour write is cold.
const WORKING = cardAt('tool_use', NOW);
const COLD = cardAt('end_turn', T0 + 61 * MIN);

/** `n` live sessions with ids live-01, live-02, ... in that order. */
function liveMany(n: number): LiveCard[] {
  return Array.from({ length: n }, (_, k) => live(`live-${String(k + 1).padStart(2, '0')}`, `Session ${k + 1}`));
}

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

/**
 * The Live now entries: the links to Live between the group's heading and the main content, each with the text a
 * reader sees inside it and where it ends. The rail's own Live item is not one.
 */
function liveEntries(markup: string): { text: string; end: number }[] {
  const from = markup.search(/live now/i);
  const main = markup.search(/<main\b/);
  if (from < 0) return [];
  return [...markup.matchAll(/<a\b[^>]*\shref="#\/live"[^>]*>([\s\S]*?)<\/a>/g)]
    .map((m) => ({ text: textOf(m[1] ?? '').trim(), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }))
    .filter(({ text, start }) => start > from && (main < 0 || start < main) && text !== 'live')
    .map(({ text, end }) => ({ text, end }));
}

/** The given names each entry holds, entry by entry. */
const namesShown = (markup: string, name: RegExp): string[] => liveEntries(markup).map(({ text }) => name.exec(text)?.[0] ?? 'no name');

/** Every class name the markup carries. */
function classNames(markup: string): string[] {
  return [...markup.matchAll(/\sclass="([^"]*)"/g)].flatMap((m) => (m[1] ?? '').split(/\s+/)).filter((c) => c !== '');
}

describe('Shell links', () => {
  it('holds the name cachewise', () => {
    expect(shell(new QueryClient(), { name: 'replay' })).toContain('cachewise');
  });

  // Ticket #94, spec L1 Behaviour 21: "The rail holds seven items in this order ...: Home, Guide, Live, Continue,
  // What-if, Concept, Settings." What-if keeps the address #/replay (Behaviour 24).
  it('links the seven screens home, guide, live, continue, what-if, concept, settings in order', () => {
    expect(screenLinks(shell(new QueryClient(), { name: 'replay' }))).toEqual(['#/', '#/guide', '#/live', '#/continue', '#/replay', '#/concept', '#/settings']);
  });

  // Behaviour 21: the link of the screen being shown, and no other. Ticket #75, Behaviour 3: Continue is the
  // current page on "#/continue", on "#/sessions" and on "#/sessions/<id>".
  const currentRows: { what: string; route: Route; current: string[] }[] = [
    { what: 'the Replay route', route: { name: 'replay' }, current: ['#/replay'] },
    { what: 'the Live route', route: { name: 'live' }, current: ['#/live'] },
    { what: 'the Settings route', route: { name: 'settings' }, current: ['#/settings'] },
    { what: 'the Continue route', route: { name: 'continue' }, current: ['#/continue'] },
    { what: 'the All sessions route', route: { name: 'sessions' }, current: ['#/continue'] },
    { what: 'a session detail route', route: { name: 'session', id: 'sess-1' }, current: ['#/continue'] },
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
    const response: ReplayResponse = { logDir: '/logs', found: true, replay, hook: { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } } };
    client.setQueryData(['replay'], response);

    expect(textOf(shell(client, { name: 'replay' }))).toContain('400,020');
  });

  // Failure 29 quotes "No such page.".
  it('shows No such page. from the not-found route', () => {
    expect(shell(new QueryClient(), { name: 'notFound' })).toContain('No such page.');
  });

  // LPS-01 spec item 4: "Go to Home" links to "#/" in the main column; the rail's seven links (ticket #94,
  // spec L1 Behaviour 21) stay shown.
  it('keeps the rail seven screen links and adds a Go to Home link to #/ from the not-found route', () => {
    const markup = shell(new QueryClient(), { name: 'notFound' });
    const links = screenLinks(markup);
    const goHome = [...markup.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)]
      .filter((m) => textOf(m[2] ?? '').trim() === 'go to home')
      .map((m) => m[1]);

    expect({ links: [...links].sort(), goHome }).toEqual({
      links: ['#/', '#/', '#/concept', '#/continue', '#/guide', '#/live', '#/replay', '#/settings'],
      goHome: ['#/'],
    });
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
    const missing = 'no-such-session';
    const seed = async (): Promise<QueryClient> => {
      const client = new QueryClient();
      client.setQueryData(['sessions'], sessions);
      await client.prefetchQuery({ queryKey: ['sessions', missing], queryFn: () => Promise.reject(new Error('404')) });
      return client;
    };
    const own = textOf(render(await seed(), createElement(SessionDetail, { id: missing }))).trim();

    const text = textOf(shell(await seed(), { name: 'session', id: missing }));

    expect({ drawn: own.length > 0, own: text.includes(own), noSuchPage: text.includes('no such page.') }).toEqual({ drawn: true, own: true, noSuchPage: false });
  });

  // Behaviour 24: a chart's class names stay with the chart. The example is the break dots, one of each kind.
  it("carries no class name the break dots' elements carry", () => {
    const dots: AxisDot[] = [
      { key: 'd1', minutes: 3, kind: 'warm', name: 'warm return', facts: 'd' },
      { key: 'd2', minutes: 10, kind: 'cold', name: 'cold return', facts: 'e' },
      { key: 'd3', minutes: 20, kind: 'busy', name: 'busy break', facts: 'f' },
    ];
    const chart = new Set(classNames(renderToStaticMarkup(createElement(BreakDots, { title: 'Breaks', dots, busyCold: 1 }))));

    const own = classNames(shell(new QueryClient(), { name: 'notFound' }));

    expect({ chart: chart.size > 0, shared: own.filter((c) => chart.has(c)) }).toEqual({ chart: true, shared: [] });
  });
});

describe('Live now group', () => {
  it('is headed Live now with 3 live sessions', () => {
    expect(textOf(shell(seededLive(THREE), { name: 'replay' }))).toContain('live now');
  });

  // Behaviour 22: at most the first 8, in the order the live view supplies them. Ticket #94, spec L1 Behaviour 23:
  // each entry links to Live, so the entries are told apart by name.
  const EIGHT = ['session 1', 'session 2', 'session 3', 'session 4', 'session 5', 'session 6', 'session 7', 'session 8'];
  const countRows: { what: string; n: number; names: string[] }[] = [
    { what: '1 live session', n: 1, names: ['session 1'] },
    { what: '3 live sessions', n: 3, names: ['session 1', 'session 2', 'session 3'] },
    { what: '8 live sessions', n: 8, names: EIGHT },
    { what: '9 live sessions', n: 9, names: EIGHT },
    { what: '11 live sessions', n: 11, names: EIGHT },
  ];

  it.each(countRows)('links $names.length sessions to Live in the live order given $what', ({ n, names }) => {
    expect(namesShown(shell(seededLive(liveMany(n)), { name: 'replay' }), /\bsession \d+\b/)).toEqual(names);
  });

  // Behaviour 22: the same group on every screen, read from the one live state.
  const routeRows: { what: string; route: Route }[] = [
    { what: 'the Sessions route', route: { name: 'sessions' } },
    { what: 'the Replay route', route: { name: 'replay' } },
    { what: 'the Settings route', route: { name: 'settings' } },
  ];

  it.each(routeRows)('holds the same 3 links from $what', ({ route }) => {
    expect(namesShown(shell(seededLive(THREE), route), /\b(?:alpha|bravo|charlie)\b/)).toEqual(['alpha', 'bravo', 'charlie']);
  });

  // Behaviour 22 and 52: a title names the session; an untitled session with no start is named by its project. Ticket
  // #94, spec L1 Behaviour 23: the entries "show the session's name and countdown". The sessions wrote a 1-hour cache
  // 2 minutes before NOW, so 58:00 is left.
  it('shows each session by the name the Live screen shows, with its countdown', () => {
    const cards = [live('live-a', 'Alpha'), { ...WAITING, sessionId: 'live-z', title: null, startTs: null, project: 'proj-z', projectPath: '/home/u/proj-z' }, live('live-c', 'Charlie')];

    expect(liveEntries(shell(seededLive(cards), { name: 'replay' })).map(({ text }) => text)).toEqual([
      expect.stringMatching(/\balpha\b.*\b58:00\b/),
      expect.stringMatching(/\bproj-z\b.*\b58:00\b/),
      expect.stringMatching(/\bcharlie\b.*\b58:00\b/),
    ]);
  });

  // Ticket #94, spec L1 Behaviour 23: "Its Live now entries link to Live", whatever the session's id.
  it("links a session whose id holds a space to Live and not to the session's page", () => {
    const markup = shell(seededLive([live('a b', 'Alpha')]), { name: 'replay' });

    expect({ entries: namesShown(markup, /\balpha\b/), sessionPages: sessionLinks(markup) }).toEqual({ entries: ['alpha'], sessionPages: [] });
  });

  // Behaviour 22: each entry is preceded by a dot marked by its state (Ruling 2): entries of one state are
  // drawn alike once their id and name are set aside, and entries of the three states are drawn apart.
  it("marks each entry's dot with its session's state", () => {
    const cards = [live('s-a', 'Alpha', WORKING), live('s-b', 'Bravo', WORKING), live('s-c', 'Charlie', WAITING), live('s-d', 'Delta', COLD), live('s-e', 'Echo', WAITING)];
    const markup = shell(seededLive(cards), { name: 'replay' });
    const ends = liveEntries(markup).map(({ end }) => end);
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

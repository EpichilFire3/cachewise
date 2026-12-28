import { utimes } from 'node:fs/promises';
import { join } from 'node:path';
import type { QueryKey } from '@tanstack/react-query';
import type { Hono } from 'hono';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueResponse, SessionsResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import { chooseClient, stored, visit, type ClientLabel, type Kept } from './clientRig';
import { COLD, responseOf } from './continueFixtures';
import { clipboardTakes } from './continueRig';
import { norm, settle } from './detailsRig';
import { type ModePage, namesOf, openMode, restoreStorage } from './displayModeRig';
import { clickOn, elementsIn, type FakeElement } from './fakePage';
import { assistant, fixtureDirs, getJson, HOUR, humanPrompt, jsonl, loadFixture, SEC, T0, type Files } from './jsonl';
import { closeRigs, LIVE_NOW, liveOf, startRig } from './liveFixtures';
import { buttonNamed } from './marksRig';
import { MIN } from './replayFixtures';
import { liveResponse } from './shellFixtures';
import { tableHeaded } from './statementText';
import { customTitle } from './titles';

// The table of All sessions: spec ui-declutter-and-cache-actions Behaviour 49 (its columns, the name's link, the state
// chip, the arrow of the sorted column) and the row's Reopen, whose action per client is Data flow "Reopen" step 3. The
// lists are what the real app serves for the logs; the client is chosen on Continue, as a person does, and kept in the
// fake browser storage. The clipboard is a fake at the browser's boundary.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await closeRigs();
});

const SCREEN_NOW = T0 + 30 * HOUR;

/** A titled session whose one turn ended at `at`, its cache written for 1 hour. */
const ended = (id: string, title: string, at: number): string =>
  jsonl(customTitle(title, id), humanPrompt(at - 5 * SEC), assistant({ id: `msg_${title.toLowerCase().replace(/\s+/g, '_')}`, at, stop: 'end_turn', usage: { write1h: 100_000 } }));

/** Two sessions, both long cold at SCREEN_NOW. */
const TWO: Files = {
  'proj-a/sess-lens.jsonl': ended('sess-lens', 'Lens study', T0),
  'proj-a/sess-prism.jsonl': ended('sess-prism', 'Prism study', T0 + HOUR),
};

/** An id holding a semicolon, which ends a command in a terminal, beside a safe one. */
const UNSAFE: Files = {
  'proj-a/sess;cont-qx7.jsonl': ended('sess;cont-qx7', 'Unsafe study', T0),
  'proj-a/sess-prism.jsonl': ended('sess-prism', 'Prism study', T0 + HOUR),
};

/** What browser storage holds after the person chose the client on Continue; the choice there starts at another client. */
async function keptAfterChoosing(client: ClientLabel): Promise<Kept> {
  const page = await visit(responseOf([client === 'VS Code' ? COLD : { ...COLD, isVsCode: true }]));
  await chooseClient(page.root, client);
  const kept = stored();
  await page.unmount();
  return kept;
}

/** All sessions over what the app serves, on a visit that finds `kept` in browser storage. */
async function open(app: Hono, now: number, live: LiveResponse, kept: Kept): Promise<ModePage> {
  const data: [QueryKey, unknown][] = [
    [['sessions'], await getJson<SessionsResponse>(app, '/api/sessions')],
    [['continue'], await getJson<ContinueResponse>(app, '/api/continue')],
    [['live'], live],
  ];
  const page = await openMode(
    { kind: 'working' },
    async () => {
      for (const [key, value] of kept) globalThis.localStorage.setItem(key, value);
      return createElement((await import('../ui/screens/Sessions')).Sessions);
    },
    now,
    data,
  );
  pages.push(page);
  return page;
}

async function openFiles(files: Files, kept: Kept = []): Promise<ModePage> {
  const { app } = await loadFixture(files);
  return open(app, SCREEN_NOW, { ...liveResponse([]), now: SCREEN_NOW }, kept);
}

function rowOf(page: ModePage, name: string): FakeElement {
  const row = elementsIn(page.root).find((e) => e.nodeName === 'TR' && norm(e.textContent).includes(name));
  if (row === undefined) throw new Error(`no row names ${name}`);
  return row;
}

/** The row's Reopen controls: buttons, or links where the client opens an address. */
function reopensIn(page: ModePage, name: string): FakeElement[] {
  const all = elementsIn(page.root);
  return elementsIn(rowOf(page, name)).filter((e) => ['BUTTON', 'A'].includes(e.nodeName) && namesOf(e, all).some((given) => /\breopen\b/.test(given)));
}

function reopenIn(page: ModePage, name: string): FakeElement {
  const [control] = reopensIn(page, name);
  if (control === undefined) throw new Error(`the row of ${name} has no Reopen`);
  return control;
}

const LAST_ACTIVE = /^last active\b/;

describe('the columns of All sessions', () => {
  it('are Session, Project, State, Last active, Requests, Tokens and Cost, in that order', async () => {
    const page = await openFiles(TWO);

    const headings = tableHeaded(page.markup(), LAST_ACTIVE).headings.slice(0, 7);

    expect(headings).toEqual(['session', 'project', 'state', 'last active', 'requests', 'tokens', 'cost']);
  });

  it('end in one Reopen on each row', async () => {
    const page = await openFiles(TWO);

    expect(['lens study', 'prism study'].map((name) => reopensIn(page, name).length)).toEqual([1, 1]);
  });
});

describe("a session's name", () => {
  // A link with an address is what a middle click opens in a new tab.
  it("is a link with the address of the session's page", async () => {
    const page = await openFiles(TWO);

    const links = elementsIn(rowOf(page, 'lens study')).filter((e) => e.nodeName === 'A' && norm(e.textContent) === 'lens study');

    expect(links.map((link) => link.getAttribute('href'))).toEqual(['#/sessions/sess-lens']);
  });
});

describe('the sorted column', () => {
  const headers = (page: ModePage): FakeElement[] => elementsIn(page.root).filter((e) => e.nodeName === 'TH');

  it('has the arrow icon, and no other column has one, after its heading is pressed', async () => {
    const page = await openFiles(TWO);
    const heading = headers(page).find((th) => /^session\b/.test(norm(th.textContent)));
    if (heading === undefined) throw new Error('the table has no Session heading');

    clickOn(buttonNamed(heading, /./));
    await settle();

    const named = (kept: (th: FakeElement) => boolean): string[] => headers(page).filter(kept).map((th) => norm(th.textContent));
    expect({
      sorted: named((th) => ['ascending', 'descending'].includes(th.getAttribute('aria-sort') ?? '')),
      arrows: named((th) => elementsIn(th).some((e) => e.nodeName.toLowerCase() === 'svg' || ('innerHTML' in e && String(e.innerHTML).includes('<svg')))),
    }).toEqual({ sorted: ['session'], arrows: ['session'] });
  });
});

describe('Reopen on a row', () => {
  const copied: { client: ClientLabel; what: string; text: string }[] = [
    { client: 'Terminal', what: 'the resume command', text: 'claude --resume sess-lens' },
    { client: 'Claude app', what: "the session's name", text: 'Lens study' },
  ];

  it.each(copied)('puts $what on the clipboard under the choice $client', async ({ client, text }) => {
    const kept = await keptAfterChoosing(client);
    const written = clipboardTakes();
    const page = await openFiles(TWO, kept);

    clickOn(reopenIn(page, 'lens study'));
    await settle();

    expect(written).toEqual([text]);
  });

  // Data flow "Reopen" step 3. The form of the extension's address is not in the spec, as in continueClient.test.ts.
  it('links to an address outside cachewise that carries the session id under the choice VS Code', async () => {
    const page = await openFiles(TWO, await keptAfterChoosing('VS Code'));

    expect(reopenIn(page, 'lens study').getAttribute('href')).toMatch(/^(?!#|https?:).*sess-lens/);
  });

  it('is disabled for an id that is not safe to paste under the choice Terminal', async () => {
    const page = await openFiles(UNSAFE, await keptAfterChoosing('Terminal'));

    expect({ unsafe: reopenIn(page, 'unsafe study').hasAttribute('disabled'), safe: reopenIn(page, 'prism study').hasAttribute('disabled') }).toEqual({ unsafe: true, safe: false });
  });
});

describe('the state of a session', () => {
  /** A session at work, one waiting inside its 1-hour window and one left 26 hours ago, each file as old as its last line. */
  async function openStates(): Promise<ModePage> {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(LIVE_NOW);
    const recent = LIVE_NOW - 2 * MIN;
    const old = LIVE_NOW - 26 * HOUR;
    const written: { file: string; at: number; text: string }[] = [
      {
        file: 'proj-a/sess-work.jsonl',
        at: recent,
        text: jsonl(customTitle('Alpha study', 'sess-work'), humanPrompt(recent - 5 * SEC), assistant({ id: 'msg_alpha', at: recent, stop: 'tool_use', usage: { write1h: 100_000 } })),
      },
      { file: 'proj-a/sess-wait.jsonl', at: recent, text: ended('sess-wait', 'Bravo study', recent) },
      { file: 'proj-a/sess-cold.jsonl', at: old, text: ended('sess-cold', 'Charlie study', old) },
    ];
    const dirs = await fixtureDirs(Object.fromEntries(written.map(({ file, text }) => [file, text])));
    for (const { file, at } of written) await utimes(join(dirs.logDir, file), new Date(at), new Date(at));
    const { app } = await startRig(dirs);
    return open(app, LIVE_NOW, await liveOf(app), []);
  }

  const NAMES = ['alpha study', 'bravo study', 'charlie study'];

  it('reads Working, Warm or Cold in the State column', async () => {
    const page = await openStates();

    const { headings, rows } = tableHeaded(page.markup(), LAST_ACTIVE);
    const at = headings.indexOf('state');
    expect(NAMES.map((name) => rows.find((row) => (row[0] ?? '').includes(name))?.[at])).toEqual(['working', 'warm', 'cold']);
  });

  it('leaves Reopen off the row of a Working session alone', async () => {
    const page = await openStates();

    expect(NAMES.map((name) => reopensIn(page, name).length)).toEqual([0, 1, 1]);
  });
});

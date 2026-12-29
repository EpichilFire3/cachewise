import type { QueryKey } from '@tanstack/react-query';
import type { Hono } from 'hono';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import type { ContinueResponse, SessionDetailResponse, SessionsResponse } from '../server/app';
import type { Route } from '../ui/lib/route';
import { chooseClient, stored, visit } from './clientRig';
import { COLD, responseOf } from './continueFixtures';
import { clipboardTakes } from './continueRig';
import { norm, settle } from './detailsRig';
import { type ModePage, namesOf, openMode, restoreStorage } from './displayModeRig';
import { clickOn, elementsIn } from './fakePage';
import { assistant, detailPath, getJson, humanPrompt, SEC } from './jsonl';
import { closeRigs, LIVE_NOW, liveOf, SESSION_ID, sessionDirs, startRig } from './liveFixtures';
import { putMarks } from './marksHome';
import { buttonNamed } from './marksRig';
import { withOrigin } from './origins';
import { MIN } from './replayFixtures';
import { customTitle } from './titles';

// Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 89: a session Claude Code lists as "fix login" and named
// "Auth bug" in cachewise. Where Reopen names it on a Live card, on its page and in a row of All sessions, the data is
// what the real app serves once the name is saved; the session ran in VS Code, so that is the first client. The
// clipboard is a fake at the browser's boundary.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await closeRigs();
});

/** The page's text as written, each run of white space one space. */
const textOn = (page: ModePage): string => page.root.textContent.replace(/\s+/g, ' ');

async function openCard(session: ContinueSession): Promise<ModePage> {
  const page = await visit(responseOf([session]));
  pages.push(page);
  return page;
}

const TITLED: ContinueSession = { ...COLD, title: 'fix login' };
const RENAMED: ContinueSession = { ...TITLED, marks: { name: 'Auth bug' } };

const LINE = "or: Session history, then 'fix login' (named 'Auth bug' here)";

/** The real app over the one session, two minutes into its 1-hour window, once it is named "Auth bug". */
async function renamedApp(): Promise<Hono> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(LIVE_NOW);
  const at = LIVE_NOW - 2 * MIN;
  const lines = [humanPrompt(at - 5 * SEC), assistant({ id: 'msg_1', at, stop: 'end_turn', usage: { write1h: 100_000 } })].map((line) => withOrigin(line, { cwd: '/home/u/work/orrery', entrypoint: 'claude-vscode' }));
  const { app } = await startRig(await sessionDirs(at, customTitle('fix login', SESSION_ID), ...lines));
  await putMarks(app, [SESSION_ID], { name: 'Auth bug' });
  return app;
}

/** The Shell on the route over what the app serves; `kept` is what an earlier visit left in browser storage. */
async function openServed(app: Hono, route: Route, kept: [string, string][] = []): Promise<ModePage> {
  const data: [QueryKey, unknown][] = [
    [['live'], await liveOf(app)],
    [['continue'], await getJson<ContinueResponse>(app, '/api/continue')],
    [['sessions'], await getJson<SessionsResponse>(app, '/api/sessions')],
    [['sessions', SESSION_ID], await getJson<SessionDetailResponse>(app, detailPath(SESSION_ID))],
  ];
  const page = await openMode(
    { kind: 'working' },
    async () => {
      for (const [key, value] of kept) globalThis.localStorage.setItem(key, value);
      return createElement((await import('../ui/Shell')).Shell, { route });
    },
    LIVE_NOW,
    data,
  );
  pages.push(page);
  return page;
}

describe('the VS Code line', () => {
  const rows: { what: string; session: ContinueSession; line: string; mentions: number }[] = [
    { what: 'when the two differ', session: RENAMED, line: LINE, mentions: 1 },
    { what: 'and no name in cachewise when there is none', session: TITLED, line: "or: Session history, then 'fix login'", mentions: 0 },
    { what: 'and no name in cachewise when it is the same', session: { ...TITLED, marks: { name: 'fix login' } }, line: "or: Session history, then 'fix login'", mentions: 0 },
  ];

  it.each(rows)("gives Claude Code's title, then the name in cachewise, $what", async ({ session, line, mentions }) => {
    const text = textOn(await openCard({ ...session, isVsCode: true }));

    expect({ line: text.includes(line), mentions: text.split("(named '").length - 1 }).toEqual({ line: true, mentions });
  });

  const places: { place: string; route: Route }[] = [
    { place: 'a Live card', route: { name: 'live' } },
    { place: "the session's page", route: { name: 'session', id: SESSION_ID } },
  ];

  it.each(places)("gives Claude Code's title on $place", async ({ route }) => {
    expect(textOn(await openServed(await renamedApp(), route))).toContain(LINE);
  });
});

describe('the Claude app form', () => {
  it("copies Claude Code's title and names both in its line", async () => {
    const written = clipboardTakes();
    const page = await openCard(RENAMED);
    await chooseClient(page.root, 'Claude app');
    const line = textOn(page).includes("Open the conversation named 'fix login' (named 'Auth bug' here) (phone: needs Remote Control on)");

    clickOn(buttonNamed(page.root, /^copy session name$/));
    await settle();

    expect({ line, written }).toEqual({ line: true, written: ['fix login'] });
  });
});

describe('a row of All sessions', () => {
  it("copies Claude Code's title under the Claude app choice", async () => {
    const chosen = await visit(responseOf([COLD]));
    await chooseClient(chosen.root, 'Claude app');
    const kept = stored();
    await chosen.unmount();
    const app = await renamedApp();
    const written = clipboardTakes();
    const page = await openServed(app, { name: 'sessions' }, kept);
    const all = elementsIn(page.root);
    const row = all.find((e) => e.nodeName === 'TR' && norm(e.textContent).includes('auth bug'));
    const reopen = row === undefined ? undefined : elementsIn(row).find((e) => e.nodeName === 'BUTTON' && namesOf(e, all).some((name) => /\breopen\b/.test(name)));
    if (reopen === undefined) throw new Error('no row named Auth bug has a Reopen button');

    clickOn(reopen);
    await settle();

    expect(written).toEqual(['fix login']);
  });
});

import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import type { ContinueResponse } from '../server/app';
import type { Route } from '../ui/lib/route';
import { chooseClient, clientsOffered, clientsSelected, questionsAsked, stored, visit, type ClientLabel, type Kept, type VisitOptions } from './clientRig';
import { COLD, ID, responseOf, WARM } from './continueFixtures';
import { clipboardTakes } from './continueRig';
import { norm, settle } from './detailsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { clickOn, elementsIn, type FakeElement } from './fakePage';
import { assistant, getJson, HOUR, jsonl, loadFixture, removeTempDirs, T0 } from './jsonl';
import { SESSION_ID } from './liveFixtures';
import { buttonNamed, buttonsNamed } from './marksRig';
import { withOrigin } from './origins';
import { NOW as SHELL_NOW } from './shellFixtures';
import { screenData } from './shellScreens';

// The client choice at the top of Continue and the forms of Reopen it gives every card: spec L1 Behaviour 42 (VS Code,
// Claude app), 43 (asked once, kept in the browser, the first value), 44 (the word terminal), and Failure 7 (an unknown
// client) and 8 (an id that is not safe to paste). The Terminal form is in continueCopy.test.ts.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

async function open(response: ContinueResponse, options?: VisitOptions): Promise<ModePage> {
  const page = await visit(response, options);
  pages.push(page);
  return page;
}

const openWith = (...sessions: ContinueSession[]): Promise<ModePage> => open(responseOf(sessions));

const OLDER: ContinueSession = COLD;
const NEWER: ContinueSession = { ...WARM, id: 'sess-newer', title: 'Prism study' };
const inVsCode = (session: ContinueSession): ContinueSession => ({ ...session, isVsCode: true });

/** An id holding a semicolon, which ends a command in a terminal. */
const UNSAFE: ContinueSession = { ...COLD, id: 'sess;cont-qx7', title: 'Unsafe study' };

const pageText = (page: ModePage): string => norm(page.root.textContent);

const codeLinks = (page: ModePage): FakeElement[] => elementsIn(page.root).filter((e) => e.nodeName === 'A' && norm(e.textContent).includes('open in vs code'));

describe('the client choice', () => {
  it('asks Where do you use Claude? and offers Terminal, VS Code and Claude app', async () => {
    const page = await openWith(COLD);

    expect({ questions: questionsAsked(page.root), offered: clientsOffered(page.root).sort() }).toEqual({
      questions: expect.arrayContaining(['where do you use claude?']) as unknown,
      offered: ['claude app', 'terminal', 'vs code'],
    });
  });

  // From the log to the screen: the entrypoint a transcript records, in the shapes clickTarget.test.ts reads.
  const logs: { name: string; fields: Record<string, unknown>; selected: string }[] = [
    { name: 'in the VS Code extension', fields: { entrypoint: 'claude-vscode' }, selected: 'vs code' },
    { name: 'in a terminal', fields: { entrypoint: 'cli' }, selected: 'terminal' },
    { name: 'in a client that is not known', fields: { entrypoint: 'client-qx7' }, selected: 'terminal' },
    { name: 'with no client recorded', fields: {}, selected: 'terminal' },
  ];

  it.each(logs)('starts at $selected, storing nothing, for a session that ran $name', async ({ fields, selected }) => {
    const { app } = await loadFixture({ 'proj-a/sess-1.jsonl': jsonl(withOrigin(assistant({ id: 'msg_1', at: T0 }), fields)) });
    const response = await getJson<ContinueResponse>(app, '/api/continue');

    const page = await open(response, { now: T0 + 2 * HOUR });

    expect({ selected: clientsSelected(page.root), stored: stored() }).toEqual({ selected: [selected], stored: [] });
  });

  // Each list holds the older session first, then last, so its order does not decide.
  const recents: { name: string; sessions: ContinueSession[]; selected: string }[] = [
    { name: 'the newer ran in VS Code', sessions: [OLDER, inVsCode(NEWER)], selected: 'vs code' },
    { name: 'only the older ran in VS Code', sessions: [inVsCode(OLDER), NEWER], selected: 'terminal' },
    { name: 'only the older, listed last, ran in VS Code', sessions: [NEWER, inVsCode(OLDER)], selected: 'terminal' },
  ];

  it.each(recents)('follows the most recent session when $name', async ({ sessions, selected }) => {
    const page = await openWith(...sessions);

    expect(clientsSelected(page.root)).toEqual([selected]);
  });
});

/** What browser storage holds after a person chose the client on an earlier visit. */
async function keptAfterChoosing(client: ClientLabel): Promise<Kept> {
  const page = await visit(responseOf([inVsCode(COLD)]));
  await chooseClient(page.root, client);
  const kept = stored();
  await page.unmount();
  return kept;
}

describe('a client the person chose', () => {
  it('is still selected on a later visit, whatever the most recent session ran in', async () => {
    const kept = await keptAfterChoosing('Claude app');

    const page = await open(responseOf([inVsCode(COLD)]), { kept });

    expect(clientsSelected(page.root)).toEqual(['claude app']);
  });

  const changes: { from: string; to: ClientLabel; sessions: ContinueSession[]; forms: { commands: number; links: number; names: number } }[] = [
    { from: 'VS Code', to: 'Terminal', sessions: [inVsCode(NEWER), OLDER], forms: { commands: 2, links: 0, names: 0 } },
    { from: 'Terminal', to: 'VS Code', sessions: [NEWER, OLDER], forms: { commands: 0, links: 2, names: 0 } },
    { from: 'Terminal', to: 'Claude app', sessions: [NEWER, OLDER], forms: { commands: 0, links: 0, names: 2 } },
  ];

  it.each(changes)('changes Reopen on every card from $from to $to', async ({ to, sessions, forms }) => {
    const page = await openWith(...sessions);

    await chooseClient(page.root, to);

    expect({ commands: pageText(page).split('claude --resume ').length - 1, links: codeLinks(page).length, names: buttonsNamed(page.root, /^copy session name$/).length }).toEqual(forms);
  });
});

describe('Reopen in VS Code', () => {
  // The form of the extension's address is not in the spec; that it is the address "for a session id" is.
  it('links to an address that carries the session id, outside cachewise', async () => {
    const page = await openWith(inVsCode(COLD));

    expect(codeLinks(page).map((link) => link.getAttribute('href'))).toEqual([expect.stringMatching(new RegExp(`^(?!#|https?:).*${ID}`))]);
  });
});

describe('Reopen in the Claude app', () => {
  // Failure 8: the Claude app form uses the session's name, so an unsafe id does not affect it.
  const rows: { name: string; session: ContinueSession; line: string; copied: string }[] = [
    { name: 'a session', session: COLD, line: "open the conversation named 'lens study' (phone: needs remote control on)", copied: 'Lens study' },
    { name: 'a session with an id that is not safe to paste', session: UNSAFE, line: "open the conversation named 'unsafe study' (phone: needs remote control on)", copied: 'Unsafe study' },
  ];

  it.each(rows)('copies the name of $name and says where to open it', async ({ session, line, copied }) => {
    const written = clipboardTakes();
    const page = await openWith(session);
    await chooseClient(page.root, 'Claude app');
    const said = pageText(page).includes(line);

    clickOn(buttonNamed(page.root, /^copy session name$/));
    await settle();

    expect({ said, written }).toEqual({ said: true, written: [copied] });
  });
});

describe('the word terminal under the Claude app choice', () => {
  it("occurs once on Continue, as the client choice's label", async () => {
    const page = await openWith(NEWER, OLDER, UNSAFE, { ...COLD, id: 'sess-no-folder', projectPath: null });

    await chooseClient(page.root, 'Claude app');

    expect({ count: pageText(page).match(/terminal/g)?.length ?? 0, offered: clientsOffered(page.root).filter((label) => label === 'terminal') }).toEqual({ count: 1, offered: ['terminal'] });
  });

  const others: { name: string; route: Route }[] = [
    { name: 'Live', route: { name: 'live' } },
    { name: "a session's page", route: { name: 'session', id: SESSION_ID } },
  ];

  it.each(others)('does not occur on $name', async ({ route }) => {
    const kept = await keptAfterChoosing('Claude app');
    const data = await screenData();
    const build = async (): Promise<ReactElement> => {
      for (const [key, value] of kept) globalThis.localStorage.setItem(key, value);
      const { Shell } = await import('../ui/Shell');
      return createElement(Shell, { route });
    };

    const page = await openMode({ kind: 'working' }, build, SHELL_NOW, data);
    pages.push(page);

    expect({ headings: elementsIn(page.root).filter((e) => e.nodeName === 'H1').length, terminal: pageText(page).match(/terminal/g) ?? [] }).toEqual({ headings: 1, terminal: [] });
  });
});

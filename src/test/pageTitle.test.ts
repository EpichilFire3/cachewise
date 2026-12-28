import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { fakeClockAndFrames, stubMotion } from './conceptRig';
import { settle } from './detailsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { assistant, detailPath, getJson, humanPrompt, loadFixture, oneSession, onlyId, removeTempDirs, SEC, T0 } from './jsonl';
import { liveResponse, NOW } from './shellFixtures';
import { customTitle } from './titles';

// Ticket #94, spec L1 Behaviour 24: "A screen's browser title names the screen; a session's page is titled "<name> -
// cachewise"." The whole App is mounted at an address on the fake page of displayModeRig.ts; the server's answers are
// those of the real routes over one session's log, and the live state holds no session. The titles a route alone gives
// are in routeCodec.test.ts.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** The browser title once the App has opened at the session's address. */
async function titleOfSession(name: string): Promise<unknown> {
  const loaded = await loadFixture(oneSession(customTitle(name, 'sess-1'), humanPrompt(T0 - SEC), assistant({ id: 'msg_1', at: T0 })));
  const id = onlyId(loaded);
  const answers: { path: string; key: QueryKey; body: unknown }[] = [
    { path: '/api/live', key: ['live'], body: liveResponse([]) },
    { path: '/api/sessions', key: ['sessions'], body: await getJson<SessionsResponse>(loaded.app, '/api/sessions') },
    { path: detailPath(id), key: ['sessions', id], body: await getJson<SessionDetailResponse>(loaded.app, detailPath(id)) },
  ];
  const page = await openMode(
    { kind: 'working' },
    async () => {
      fakeClockAndFrames();
      stubMotion(false);
      const hash = `#/sessions/${id}`;
      vi.stubGlobal('location', { hash, href: `http://127.0.0.1:4179/${hash}`, origin: 'http://127.0.0.1:4179', pathname: '/', search: '' });
      vi.stubGlobal('history', { state: null, length: 1, pushState: () => undefined, replaceState: () => undefined });
      vi.stubGlobal('fetch', (input: unknown) => {
        const answer = answers.find(({ path }) => String(input).endsWith(path));
        return answer === undefined ? Promise.reject(new Error(`the stand-in server has no answer for ${String(input)}`)) : Promise.resolve(Response.json(answer.body));
      });
      return createElement((await import('../ui/App')).App);
    },
    NOW,
    answers.map(({ key, body }) => [key, body]),
  );
  pages.push(page);
  for (let turn = 0; turn < 5; turn++) {
    await vi.advanceTimersByTimeAsync(10);
    await settle();
  }
  return Reflect.get(page.root.ownerDocument ?? {}, 'title');
}

describe('the browser title', () => {
  it("titles a session's page with the session's name", async () => {
    expect(await titleOfSession('Lens study')).toBe('Lens study - cachewise');
  });
});

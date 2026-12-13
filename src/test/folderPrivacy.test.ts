import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cannotStart } from './fakePowerShell';
import { detailPath, readTree, tempDir } from './jsonl';
import { closeRigs, LIVE_NOW, waitingLines5m, type LiveRig } from './liveFixtures';
import { dueRig, END, firedRecord } from './notifyRig';
import { HELPER, installExtension, withOrigin } from './origins';

// Ticket #28, the click target constraint: the session's folder is read from the transcript when the
// notify fires and never stored in the parse cache or the hook log, or shown in the interface. The session
// is one VS Code started with the helper installed, so the click target does use the folder.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await closeRigs();
});

const MARKER = 'private-folder-qx7';

/** The app after the notify of a session in the marked folder has fired. */
async function firedRig(): Promise<LiveRig> {
  const userHome = await tempDir();
  await installExtension(userHome, HELPER);
  vi.stubEnv('HOME', userHome);
  const lines = waitingLines5m(END).map((line) => withOrigin(line, { cwd: `/home/u/${MARKER}`, entrypoint: 'claude-vscode' }));
  const rig = await dueRig('windows', cannotStart, lines);
  await firedRecord(rig);
  return rig;
}

describe('no session folder', () => {
  const routes: { route: string; path: string }[] = [
    { route: 'GET /api/live', path: '/api/live' },
    { route: 'GET /api/sessions', path: '/api/sessions' },
    { route: 'GET /api/sessions/:id', path: detailPath('sess-1') },
  ];

  it.each(routes)('serves no session folder from $route', async ({ path }) => {
    const rig = await firedRig();

    const response = await rig.app.request(path);

    const text = await response.text();
    expect({ status: response.status, session: text.includes('sess-1'), folder: text.includes(MARKER) }).toEqual({
      status: 200,
      session: true,
      folder: false,
    });
  }, 30_000);

  it('keeps no session folder in the home folder after a fired notify', async () => {
    const rig = await firedRig();

    const files = await readTree(rig.homeDir);

    const holding = (text: string) => Object.keys(files).filter((name) => files[name]?.includes(text) === true);
    expect({ log: holding('"fired"'), folder: holding(MARKER) }).toEqual({ log: ['hook-log.jsonl'], folder: [] });
  }, 30_000);
});

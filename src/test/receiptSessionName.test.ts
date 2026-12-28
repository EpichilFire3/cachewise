import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { closeRigs, fakeNotification, LIVE_NOW, liveOf, seedSettings, sendJson, sessionDirs, SESSION_ID, startRig, textOf, workingLines, type LiveRig } from './liveFixtures';
import { withOrigin } from './origins';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { connectionRows } from './settingRows';
import { customTitle } from './titles';

// Ticket #50, Behaviour 14: the receipt of the last status line report names the session by its session name, not by
// characters of its id. Behaviour 12: a session is named by its title, else its project name
// and start time; its id appears in no visible text, so the hook receipt carries the name too. The real app over
// a temporary log folder holding the live session sess-1 (folder proj-a); the clock is frozen at LIVE_NOW and runs
// on (Date only), as statusLineRoute.test.ts does.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await closeRigs();
});

const TITLE = 'Compaction study';

/** A whole enough prompt_cache: 2026-12-08T13:00:00Z is 1,796,734,800 s. */
const STATUS_LINE_BODY = JSON.stringify({ session_id: SESSION_ID, prompt_cache: { ttl: '1h', warm: true, expires_at: 1_796_734_800 } });
const STOP_BODY = JSON.stringify({ session_id: SESSION_ID, hook_event_name: 'Stop' });

/** sess-1, live (a tool use two minutes ago), after the given lines; the hook route on. */
async function liveRig(lines: string[]): Promise<LiveRig> {
  const last = LIVE_NOW - 2 * MIN;
  const dirs = await sessionDirs(last, ...lines, ...workingLines(last));
  await seedSettings(dirs.homeDir, { hookRoute: true });
  return startRig(dirs);
}

const titled = (): string[] => [customTitle(TITLE, SESSION_ID)];

const postStatusLine = (rig: LiveRig) => sendJson(rig.app, 'POST', '/api/statusline', STATUS_LINE_BODY);

describe('status line receipt', () => {
  it('names a titled session by its title in the status line receipt', async () => {
    const rig = await liveRig(titled());
    await postStatusLine(rig);

    const { receipts } = await liveOf(rig.app);

    expect(receipts.statusLine?.sessionName).toBe(TITLE);
  });

  it('names an untitled session by its project jsonrag in the status line receipt', async () => {
    const last = LIVE_NOW - 2 * MIN;
    const dirs = await sessionDirs(last, ...workingLines(last).map((line) => withOrigin(line, { cwd: '/home/a/jsonrag' })));
    const rig = await startRig(dirs);
    await postStatusLine(rig);

    const { receipts } = await liveOf(rig.app);

    const name = receipts.statusLine?.sessionName ?? '';
    expect({ project: name.includes('jsonrag'), id: name.includes(SESSION_ID), folder: name.includes('proj-a') }).toEqual({
      project: true,
      id: false,
      folder: false,
    });
  });

  // Spec ui-declutter-and-cache-actions Behaviour 66: the row's chip reads "Connected <HH:MM>". LIVE_NOW is 12:00 in UTC.
  it('shows the time and no session id in the Settings Status line row', async () => {
    vi.stubEnv('TZ', 'UTC');
    const rig = await liveRig(titled());
    await postStatusLine(rig);
    const live = await liveOf(rig.app);
    fakeNotification('granted');

    const markup = renderSeeded([[['live'], live]], createElement(LiveSettings), LIVE_NOW);

    expect({ chip: connectionRows(markup).statusLine.chip, id: textOf(markup).includes(SESSION_ID) }).toEqual({ chip: 'connected 12:00', id: false });
  });
});

describe('hook receipt', () => {
  it('names a titled session by its title in the hook receipt', async () => {
    const rig = await liveRig(titled());
    await sendJson(rig.app, 'POST', '/api/hook', STOP_BODY);

    const { receipts } = await liveOf(rig.app);

    expect(receipts.hook?.sessionName).toBe(TITLE);
  });
});

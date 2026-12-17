import { appendFile, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Notice } from '../core/live';
import { noticeText } from '../core/wording';
import type { SessionDetailResponse } from '../server/app';
import type { SendInput } from './fakePowerShell';
import { detailPath, fixtureDirs, getJson, jsonl } from './jsonl';
import { closeRigs, deadline, LIVE_NOW, openEvents, seedSettings, startRig, touchSession, waitingLines5m } from './liveFixtures';
import { dueRig, END } from './notifyRig';
import { withOrigin } from './origins';
import { MIN } from './replayFixtures';
import { BEFORE, recordingShell, sentText, TITLE } from './rewriteAlertRig';
import { requestLine, SWITCHED_MODEL } from './rewriteTotalsFixtures';
import { customTitle, metaJson, runPaths } from './titles';

// Ticket #50, Behaviour 11 and its data flow step 4: notifications and Windows toasts built from a session name
// receive the project name derived from the working folder. Acceptance criterion 4 and Behaviour 12: no browser
// notification or Windows toast contains a session id, a subagent run id or an encoded log folder name. The
// session is sess-1 in the log folder proj-a (no recorded cwd encodes to it, so its working folder is the one
// its log records, /home/a/jsonrag). The Windows channel is the fake PowerShell, the declared external boundary.
// The clock is frozen at LIVE_NOW and runs on (Date only), as notifyHook.test.ts does.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

/** dueRig's session, whose notify comes due 2.5 s after LIVE_NOW, recording the working folder /home/a/jsonrag. */
const inJsonrag = (): string[] => waitingLines5m(END).map((line) => withOrigin(line, { cwd: '/home/a/jsonrag' }));

/** The notify the server pushes to an open tab, with the browser channel chosen. */
async function browserNotice(): Promise<Notice> {
  const rig = await dueRig('browser', undefined, inJsonrag());
  const events = await openEvents(rig.app);
  const fired = await deadline(10_000, events.next((e) => e.event === 'notify'), 'the notify event');
  return JSON.parse(fired.data) as Notice;
}

/** The first toast the server asks the Windows channel to show, with the Windows channel chosen. */
async function windowsToast(): Promise<SendInput> {
  const shell = recordingShell();
  await dueRig('windows', shell.run, inJsonrag());
  return deadline(20_000, shell.nth(1), 'the notify toast');
}

describe('browser notification', () => {
  it('shows neither the session id nor the log folder name in the browser notification', async () => {
    const { title, body } = noticeText(await browserNotice());

    const shown = `${title} ${body}`.toLowerCase();
    expect({ id: shown.includes('sess-1'), folder: shown.includes('proj-a') }).toEqual({ id: false, folder: false });
  }, 20_000);
});

describe('Windows toast', () => {
  it('names the session by its project jsonrag in the Windows toast', async () => {
    expect(sentText(await windowsToast())).toContain('jsonrag');
  }, 30_000);

  it('shows neither the session id nor the log folder name in the Windows toast', async () => {
    const text = sentText(await windowsToast());

    expect({ id: text.includes('sess-1'), folder: text.includes('proj-a') }).toEqual({ id: false, folder: false });
  }, 30_000);
});

describe('rewrite alert of a subagent run', () => {
  // The run of rewriteAlertLive.test.ts: its new request switches model and writes 50,000 after 100,000 cached.
  it('shows no run id, session id or log folder name in the rewrite alert of a subagent run', async () => {
    const paths = runPaths('proj-a', 'sess-1', 'agent-r1');
    const dirs = await fixtureDirs({
      [paths.session]: jsonl(customTitle(TITLE, 'sess-1'), requestLine('msg_s0', LIVE_NOW - 2 * MIN, { write5m: 100_000 })),
      [paths.run]: jsonl(requestLine('msg_r0', BEFORE, { write5m: 100_000 })),
      [paths.meta]: metaJson({ description: 'Ship re-review #23 Standards', agentType: 'ship-reviewer' }),
    });
    const runFile = join(dirs.logDir, paths.run);
    await touchSession(dirs, LIVE_NOW - 2 * MIN);
    await utimes(runFile, new Date(BEFORE), new Date(BEFORE));
    await seedSettings(dirs.homeDir, { notifyChannel: 'windows' });
    const shell = recordingShell();
    const rig = await startRig(dirs, 0, shell.run);
    const detail = await getJson<SessionDetailResponse>(rig.app, detailPath('sess-1'));
    const run = detail.subagents[0];
    if (run === undefined) throw new Error('the fixture session has no subagent run');

    await appendFile(runFile, jsonl(requestLine('msg_r1', LIVE_NOW, { write5m: 50_000 }, SWITCHED_MODEL)));
    await utimes(runFile, new Date(LIVE_NOW), new Date(LIVE_NOW));
    const sent = await deadline(10_000, shell.nth(1), 'the alert');

    const text = sentText(sent);
    expect({ run: text.includes(run.id.toLowerCase()), session: text.includes('sess-1'), folder: text.includes('proj-a') }).toEqual({
      run: false,
      session: false,
      folder: false,
    });
  }, 20_000);
});

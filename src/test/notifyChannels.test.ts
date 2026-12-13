import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Channel, Notice } from '../core/live';
import { loadHookLog } from '../server/hookLog';
import type { RunPowerShell, WindowsStatus } from '../server/windowsNotify';
import { exits, fakePowerShell, ICON_PATH, statusOutput } from './fakePowerShell';
import { fixtureDirs, getJson, jsonl, SEC } from './jsonl';
import { closeRigs, deadline, LIVE_NOW, liveOf, openEvents, seedSettings, sessionDirs, startRig, waitingLines, type LiveRig } from './liveFixtures';
import { dueRig, END, firedRecord, report } from './notifyRig';
import { MIN } from './replayFixtures';

// Ticket #28, Behaviour 15 and 16, Failure 32, 33, 41 and 42 on the running app: which channel takes a
// fired notify when Windows cannot deliver, what the hook log says of it, and the Windows status. The step
// that starts Windows PowerShell is the declared external boundary; these tests pass a fake, or none. The
// clock is frozen at LIVE_NOW and runs on (Date only), as in notifyHook.test.ts.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

const notReachable: RunPowerShell = () => Promise.reject(new Error('spawn powershell.exe ENOENT'));
const exitsOne: RunPowerShell = () => Promise.resolve({ code: 1, stdout: '' });

describe('channel of a fired notify', () => {
  it('names the browser in the log when the open tab shows the notification', async () => {
    const rig = await dueRig('browser');
    const events = await openEvents(rig.app);
    await deadline(8_000, events.next((e) => e.event === 'notify'), 'the notify event');
    await report(rig, true);

    const record = await firedRecord(rig);

    expect({ delivered: record.delivered, channel: record.channel }).toEqual({ delivered: true, channel: 'browser' });
  }, 35_000);

  const failures: { name: string; run: RunPowerShell }[] = [
    { name: 'is not reachable', run: notReachable },
    { name: 'exits 1', run: exitsOne },
    { name: 'fails to register the sender', run: fakePowerShell({ send: exits(3) }).run },
  ];

  it.each(failures)('uses the browser and names it in the log when PowerShell $name', async ({ run }) => {
    const rig = await dueRig('windows', run);
    const events = await openEvents(rig.app);
    await deadline(8_000, events.next((e) => e.event === 'notify'), 'the notify event');
    await report(rig, true);

    const record = await firedRecord(rig);

    expect({ delivered: record.delivered, channel: record.channel }).toEqual({ delivered: true, channel: 'browser' });
  }, 35_000);

  const chosen: { channel: Channel }[] = [{ channel: 'browser' }, { channel: 'windows' }];

  // Behaviour 16 quotes "no tab open" and names PowerShell in the reason of the Windows channel.
  it.each(chosen)('records the reason for each channel when neither delivers, $channel chosen', async ({ channel }) => {
    const rig = await dueRig(channel, notReachable);

    const record = await firedRecord(rig);

    expect({ delivered: record.delivered, reasons: record.reasons }).toEqual({
      delivered: false,
      reasons: { browser: 'no tab open', windows: expect.stringMatching(/powershell/i) as unknown },
    });
  }, 30_000);

  // Failure 33: the tab stays silent past its 3 seconds and Windows is unavailable, so the fire is recorded not delivered.
  it('keeps the log unchanged when a tab reports after the notify moved on', async () => {
    const rig = await dueRig('browser');
    const events = await openEvents(rig.app);
    await deadline(8_000, events.next((e) => e.event === 'notify'), 'the notify event');
    await firedRecord(rig);

    await report(rig, true);

    const records = await loadHookLog(rig.homeDir);
    expect(records.map((r) => ({ kind: r.kind, delivered: r.delivered }))).toEqual([{ kind: 'fired', delivered: false }]);
  }, 35_000);
});

// Failure 42. The server's timer runs on the real clock and goes off 2.5 s after the start; the clock it reads
// has by then jumped 2 minutes, as after a sleep. The cache went cold 5 minutes after END, 62.5 s after LIVE_NOW.
describe('a timer that ran late', () => {
  async function lateRig(): Promise<{ rig: LiveRig; notice: Notice }> {
    const rig = await dueRig('browser');
    const events = await openEvents(rig.app);
    vi.setSystemTime(LIVE_NOW + 2 * MIN);
    const event = await deadline(10_000, events.next((e) => e.event === 'notify'), 'the late notify event');
    return { rig, notice: JSON.parse(event.data) as Notice };
  }

  it('sends a notify whose timer ran late', async () => {
    const { notice } = await lateRig();

    expect({ sessionId: notice.sessionId, expiresAt: notice.expiresAt, isCold: notice.at > notice.expiresAt }).toEqual({
      sessionId: 'sess-1',
      expiresAt: END + 5 * MIN,
      isCold: true,
    });
  }, 15_000);

  it('logs a notify whose timer ran late as fired', async () => {
    const { rig } = await lateRig();
    await report(rig, true);

    await firedRecord(rig);

    const records = await loadHookLog(rig.homeDir);
    expect(records.map((r) => ({ kind: r.kind, awayStart: r.awayStart, delivered: r.delivered }))).toEqual([
      { kind: 'fired', awayStart: END, delivered: true },
    ]);
  }, 35_000);
});

describe('hook log records written without a channel', () => {
  // Failure 41. 1-hour window and M = 10: with no record the notify would be due 50 minutes after the end of turn.
  it("counts a record written without a channel as its away gap's one notify", async () => {
    const end = LIVE_NOW - 30 * SEC;
    const dirs = await sessionDirs(end, ...waitingLines(end));
    await seedSettings(dirs.homeDir, { notifyOn: true, notifyBeforeMinutes: 10 });
    const earlier = {
      kind: 'fired',
      sessionId: 'sess-1',
      awayStart: end,
      dueAt: end + 10 * SEC,
      at: end + 10 * SEC,
      delivered: true,
      tabOpen: true,
      wakeNow: null,
      wakeCold: null,
    };
    await writeFile(join(dirs.homeDir, 'hook-log.jsonl'), jsonl(JSON.stringify(earlier)));
    const rig = await startRig(dirs);

    const body = await liveOf(rig.app);

    expect(body.cards.map((c) => c.notifyDue)).toEqual([null]);
  });
});

describe('GET /api/live/windows', () => {
  const unavailable: { name: string; run: RunPowerShell | undefined }[] = [
    { name: 'the server was given no PowerShell step', run: undefined },
    { name: 'PowerShell cannot be started', run: notReachable },
  ];

  it.each(unavailable)('reports Windows notifications as not available when $name', async ({ run }) => {
    const rig = await startRig(await fixtureDirs({}), 0, run);

    const status = await getJson<WindowsStatus>(rig.app, '/api/live/windows');

    expect({ available: status.available, iconPath: status.iconPath }).toEqual({ available: false, iconPath: null });
  });

  const printed: { name: string; entry: boolean; icon: boolean }[] = [
    { name: 'both the entry and the icon file', entry: true, icon: true },
    { name: 'only the entry', entry: true, icon: false },
    { name: 'only the icon file', entry: false, icon: true },
    { name: 'neither', entry: false, icon: false },
  ];

  it.each(printed)('serves what PowerShell found: $name', async ({ entry, icon }) => {
    const shell = fakePowerShell({ status: exits(0, statusOutput({ entry, icon })) });
    const rig = await startRig(await fixtureDirs({}), 0, shell.run);

    const status = await getJson<WindowsStatus>(rig.app, '/api/live/windows');

    expect({ available: status.available, hasEntry: status.hasEntry, hasIcon: status.hasIcon, iconPath: status.iconPath }).toEqual({
      available: true,
      hasEntry: entry,
      hasIcon: icon,
      iconPath: ICON_PATH,
    });
  });

  const unreadable: { name: string; answer: ReturnType<typeof exits> }[] = [
    { name: 'exits 1', answer: exits(1, statusOutput()) },
    { name: 'prints nothing', answer: exits(0, '') },
    { name: 'prints text that is not JSON', answer: exits(0, 'Access is denied.') },
    { name: 'prints JSON of another shape', answer: exits(0, '{"entry":"yes"}') },
  ];

  it.each(unreadable)('reports Windows notifications as not available when PowerShell $name', async ({ answer }) => {
    const rig = await startRig(await fixtureDirs({}), 0, fakePowerShell({ status: answer }).run);

    const status = await getJson<WindowsStatus>(rig.app, '/api/live/windows');

    expect(status.available).toBe(false);
  });
});

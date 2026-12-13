import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Notice } from '../core/live';
import { loadHookLog } from '../server/hookLog';
import type { LiveSnapshot } from '../server/live';
import { noticeText } from '../ui/lib/format';
import { cannotStart, exits, fakePowerShell } from './fakePowerShell';
import { assistant, humanPrompt, jsonl, SEC, tempDir } from './jsonl';
import {
  appendLines,
  closeRigs,
  deadline,
  LIVE_NOW,
  liveOf,
  nextLive,
  openEvents,
  seedSettings,
  sendJson,
  sessionDirs,
  startRig,
  waitingLines5m,
} from './liveFixtures';
import { dueRig, END, firedRecord } from './notifyRig';
import { HELPER, installExtension, withOrigin } from './origins';
import { MIN } from './replayFixtures';
import { customTitle } from './titles';

// Ticket #28, Behaviour 15, 17, 19 and 20 and Failure 34 on the running app with PowerShell reachable: the
// notify that goes to Windows, its text and click target, and its removal when the away gap closes.
// PowerShell is the fake of fakePowerShell.ts. The clock is frozen at LIVE_NOW and runs on (Date only).

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await closeRigs();
});

describe('a notify that goes to Windows', () => {
  it('names Windows in the log when the browser is chosen and no tab is open', async () => {
    const rig = await dueRig('browser', fakePowerShell().run);

    const record = await firedRecord(rig);

    expect({ delivered: record.delivered, channel: record.channel }).toEqual({ delivered: true, channel: 'windows' });
  }, 30_000);

  // The settings change pushes a live event to the tab, which comes after any notify event of the fire.
  it('shows no notification in the open tab when Windows is chosen and delivers', async () => {
    const rig = await dueRig('windows', fakePowerShell().run);
    const events = await openEvents(rig.app);
    const record = await firedRecord(rig);
    await sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify({ notifyBeforeMinutes: 3 }));

    const seen: string[] = [];
    const changed = events.next((e) => {
      seen.push(e.event);
      return e.event === 'live' && (JSON.parse(e.data) as LiveSnapshot).settings.notifyBeforeMinutes === 3;
    });
    await deadline(6_000, changed, 'the live event after the settings change');

    expect({ channel: record.channel, notifies: seen.filter((name) => name === 'notify') }).toEqual({ channel: 'windows', notifies: [] });
  }, 35_000);

  // Windows fails here, so the same fire reaches both channels and their texts can be compared.
  it('carries the same text as the browser notification of the same fire', async () => {
    const shell = fakePowerShell({ send: exits(1) });
    const rig = await dueRig('windows', shell.run, [customTitle('Compaction study', 'sess-1'), ...waitingLines5m(END)]);
    const events = await openEvents(rig.app);
    const event = await deadline(8_000, events.next((e) => e.event === 'notify'), 'the notify event');

    const texts = shell.sends.map(({ title, body }) => ({ title, body }));

    expect(texts).toEqual([noticeText(JSON.parse(event.data) as Notice)]);
    expect(texts.map((t) => `${t.title} ${t.body}`.includes('Compaction study'))).toEqual([true]);
  }, 15_000);
});

describe('the click target of a sent notification', () => {
  const origins: { name: string; entrypoint: string; launch: string }[] = [
    {
      name: "the helper's address for a session VS Code started",
      entrypoint: 'claude-vscode',
      launch: 'vscode://epichilfire3.claude-session-focus/focus?session=sess-1&ipc=&folder=/home/u/work',
    },
    { name: 'the detail page for a session the terminal started', entrypoint: 'cli', launch: 'http://127.0.0.1:4321/#/sessions/sess-1' },
  ];

  it.each(origins)('is $name', async ({ entrypoint, launch }) => {
    const userHome = await tempDir();
    await installExtension(userHome, HELPER);
    vi.stubEnv('HOME', userHome);
    const shell = fakePowerShell();
    const lines = waitingLines5m(END).map((line) => withOrigin(line, { cwd: '/home/u/work', entrypoint }));
    await dueRig('windows', shell.run, lines, 4321);

    const sent = await deadline(10_000, shell.sent, 'the send');

    expect(decodeURIComponent(sent.launch)).toBe(launch);
  }, 15_000);
});

describe('removal when the away gap closes', () => {
  // The notify fired 2.5 s after LIVE_NOW; the user comes back just after.
  const backAt = LIVE_NOW + 2_600;

  it("removes the session's notification when a typed prompt closes its away gap", async () => {
    const shell = fakePowerShell();
    const rig = await dueRig('windows', shell.run);
    await firedRecord(rig);
    const before = shell.removes.length;

    await appendLines(rig, backAt, humanPrompt(backAt));
    const removed = await deadline(6_000, shell.removed, 'the removal');

    expect({ before, tag: removed.tag }).toEqual({ before: 0, tag: shell.sends[0]?.tag });
  }, 35_000);

  const failures: { name: string; remove: ReturnType<typeof exits> }[] = [
    { name: 'PowerShell cannot start', remove: cannotStart },
    { name: 'PowerShell exits 1', remove: exits(1) },
  ];

  // Failure 34. The reply opens a new away gap, due 4 minutes after it with the 5-minute window and M = 1.
  it.each(failures)('tries a removal once and leaves the log and the next pending notify alone when $name', async ({ remove }) => {
    const replyAt = backAt + 100;
    const shell = fakePowerShell({ remove });
    const rig = await dueRig('windows', shell.run);
    await firedRecord(rig);
    const pending = nextLive(rig.live, (s) => s.cards[0]?.notifyDue === replyAt + 4 * MIN);

    await appendLines(
      rig,
      replyAt,
      humanPrompt(backAt),
      assistant({ id: 'msg_reply', at: replyAt, stop: 'end_turn', usage: { write5m: 100_000 } }),
    );
    await deadline(6_000, Promise.all([shell.removed, pending]), 'the removal and the next pending notify');

    const records = await loadHookLog(rig.homeDir);
    expect({ removes: shell.removes.length, records: records.map((r) => ({ kind: r.kind, channel: r.channel })) }).toEqual({
      removes: 1,
      records: [{ kind: 'fired', channel: 'windows' }],
    });
  }, 35_000);

  // Failure 34: the away gap closed while no server ran, so the notification stays.
  it('removes nothing at a start after the away gap closed while the server was down', async () => {
    const end = LIVE_NOW - 4 * MIN - 30 * SEC;
    const closedAt = LIVE_NOW - 10 * SEC;
    const dirs = await sessionDirs(closedAt, ...waitingLines5m(end), humanPrompt(closedAt));
    await seedSettings(dirs.homeDir, { notifyOn: true, notifyBeforeMinutes: 1, notifyChannel: 'windows' });
    const record = {
      kind: 'fired',
      sessionId: 'sess-1',
      awayStart: end,
      dueAt: end + 4 * MIN,
      at: end + 4 * MIN,
      delivered: true,
      tabOpen: false,
      channel: 'windows',
      wakeNow: null,
      wakeCold: null,
    };
    await writeFile(join(dirs.homeDir, 'hook-log.jsonl'), jsonl(JSON.stringify(record)));
    const shell = fakePowerShell();
    const rig = await startRig(dirs, 0, shell.run);

    await liveOf(rig.app);

    expect(shell.removes).toEqual([]);
  });
});

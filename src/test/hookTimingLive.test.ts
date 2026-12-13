import { utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HookReplay } from '../core/hook';
import type { Notice } from '../core/live';
import type { LiveSettings } from '../server/liveSettings';
import { assistant, fixtureDirs, getJson, HOUR, humanPrompt, jsonl, SEC, writeTree } from './jsonl';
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
  waitingLines,
  type LiveRig,
} from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec Behaviour 1 to 6, 9 and 10 on the running app: what moves a pending notify while the server runs,
// the bounds of M, and the hook replay the Replay and Settings routes serve for the current M. The clock
// is frozen at LIVE_NOW and runs on from there, as in notifyHook.test.ts.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

const put = (rig: LiveRig, body: Record<string, unknown>) => sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify(body));

/** A turn that ends at endTs, whose last request wrote 5-minute cache tokens. */
function waitingLines5m(endTs: number): string[] {
  return [humanPrompt(endTs - 5 * SEC), assistant({ id: 'msg_end', at: endTs, stop: 'end_turn', usage: { write5m: 100_000 } })];
}

describe('live hook timing', () => {
  // Behaviour 5: due at 50 minutes after the end of turn, then 50 minutes after the wakeup.
  it('moves the pending notify when a wakeup arrives while the server runs', async () => {
    const end = LIVE_NOW - 10 * MIN;
    const dirs = await sessionDirs(end, ...waitingLines(end));
    await seedSettings(dirs.homeDir, { notifyOn: true, notifyBeforeMinutes: 10 });
    const rig = await startRig(dirs);
    const before = (await liveOf(rig.app)).cards[0]?.notifyDue;
    const woken = nextLive(rig.live, (s) => s.cards[0]?.lastTs === LIVE_NOW);

    await appendLines(rig, LIVE_NOW, assistant({ id: 'msg_wake', at: LIVE_NOW, stop: 'end_turn', usage: { write1h: 100_000 } }));
    await deadline(6_000, woken, 'the card after a wakeup');
    const after = (await liveOf(rig.app)).cards[0]?.notifyDue;

    expect({ before, after }).toEqual({ before: LIVE_NOW + 40 * MIN, after: LIVE_NOW + 50 * MIN });
  }, 15_000);

  // Behaviour 4. The 5-minute window and M = 1 are due 4 minutes after the end of turn, 2.5 s after LIVE_NOW.
  it('leaves no pending notify when a wakeup follows the fired one', async () => {
    const end = LIVE_NOW - 4 * MIN + 2_500;
    const wakeAt = LIVE_NOW + 2_600;
    const dirs = await sessionDirs(end, ...waitingLines5m(end));
    await seedSettings(dirs.homeDir, { notifyOn: true, notifyBeforeMinutes: 1 });
    const rig = await startRig(dirs);
    const events = await openEvents(rig.app);
    await deadline(8_000, events.next((e) => e.event === 'notify'), 'the notify event');
    await sendJson(rig.app, 'POST', '/api/live/notified', JSON.stringify({ sessionId: 'sess-1', shown: true }));
    const woken = nextLive(rig.live, (s) => s.cards[0]?.lastTs === wakeAt);

    await appendLines(rig, wakeAt, assistant({ id: 'msg_wake', at: wakeAt, stop: 'end_turn', usage: { write5m: 100_000 } }));
    await deadline(6_000, woken, 'the card after a wakeup');

    const body = await liveOf(rig.app);
    expect(body.cards.map((c) => ({ lastTs: c.lastTs, notifyDue: c.notifyDue }))).toEqual([{ lastTs: wakeAt, notifyDue: null }]);
  }, 20_000);

  it('does not move the due time for a subagent request', async () => {
    const end = LIVE_NOW - 2 * MIN;
    const dirs = await sessionDirs(end, ...waitingLines(end));
    const runFile = 'proj-a/sess-1/subagents/agent-a1.jsonl';
    await writeTree(dirs.logDir, {
      [runFile]: jsonl(assistant({ id: 'msg_run', at: end + MIN, stop: 'end_turn', usage: { write1h: 100_000 } })),
    });
    await utimes(join(dirs.logDir, runFile), new Date(end + MIN), new Date(end + MIN));
    await seedSettings(dirs.homeDir, { notifyOn: true, notifyBeforeMinutes: 10 });
    const rig = await startRig(dirs);

    const body = await liveOf(rig.app);

    expect(body.cards[0]?.notifyDue).toBe(end + 50 * MIN);
  });

  // Behaviour 5. sess-1 was 16 minutes past due when the hook was switched on, so it has no pending notify;
  // under M = 2 it is still past due, while sess-2 comes due 4 s after LIVE_NOW. An overdue fire of sess-1
  // would be pushed before it.
  it('fires nothing for a gap already past due when M is changed', async () => {
    const oldEnd = LIVE_NOW - 20 * MIN;
    const youngEnd = LIVE_NOW - 3 * MIN + 4 * SEC;
    const dirs = await fixtureDirs({
      'proj-a/sess-1.jsonl': jsonl(...waitingLines5m(oldEnd)),
      'proj-a/sess-2.jsonl': jsonl(...waitingLines5m(youngEnd)),
    });
    await utimes(join(dirs.logDir, 'proj-a/sess-1.jsonl'), new Date(oldEnd), new Date(oldEnd));
    await utimes(join(dirs.logDir, 'proj-a/sess-2.jsonl'), new Date(youngEnd), new Date(youngEnd));
    const rig = await startRig(dirs);
    const events = await openEvents(rig.app);
    await put(rig, { notifyOn: true, notifyBeforeMinutes: 1 });
    await put(rig, { notifyBeforeMinutes: 2 });

    const first = await deadline(10_000, events.next((e) => e.event === 'notify'), 'the first notify event');

    expect((JSON.parse(first.data) as Notice).sessionId).toBe('sess-2');
  }, 20_000);
});

describe('M at its bounds', () => {
  const bounds: { minutes: number }[] = [{ minutes: 1 }, { minutes: 30 }];

  it.each(bounds)('accepts a change to an M of $minutes', async ({ minutes }) => {
    const rig = await startRig(await fixtureDirs({}));

    const response = await put(rig, { notifyBeforeMinutes: minutes });

    const settings = (await response.json()) as LiveSettings;
    expect({ status: response.status, minutes: settings.notifyBeforeMinutes }).toEqual({ status: 200, minutes });
  });

  it.each(bounds)('keeps a saved M of $minutes', async ({ minutes }) => {
    const dirs = await fixtureDirs({});
    await writeFile(
      join(dirs.homeDir, 'settings.json'),
      JSON.stringify({ hookRoute: false, notifyOn: true, notifyBeforeMinutes: minutes, notifyOnSince: LIVE_NOW - HOUR }),
    );
    const rig = await startRig(dirs);

    const body = await liveOf(rig.app);

    expect(body.settings.notifyBeforeMinutes).toBe(minutes);
  });

  it('refuses a change with an M of 0 and changes nothing', async () => {
    const rig = await startRig(await fixtureDirs({}));

    const response = await put(rig, { notifyOn: true, notifyBeforeMinutes: 0 });

    const { settings } = await liveOf(rig.app);
    expect({ accepted: response.ok, notifyOn: settings.notifyOn, minutes: settings.notifyBeforeMinutes }).toEqual({
      accepted: false,
      notifyOn: false,
      minutes: 10,
    });
  });
});

describe('hook replay routes', () => {
  const routes: { path: string }[] = [{ path: '/api/replay' }, { path: '/api/settings' }];

  // The agent stopped at 10:00 and the user came back at 11:30: a near miss at M = 7. The hook stays off.
  it.each(routes)('serves the row of the new M from GET $path after M is changed', async ({ path }) => {
    const end = LIVE_NOW - 2 * HOUR;
    const back = LIVE_NOW - 30 * MIN;
    const rig = await startRig(await sessionDirs(back, ...waitingLines(end), humanPrompt(back)));
    await put(rig, { notifyBeforeMinutes: 7 });

    const { hook } = await getJson<{ hook: HookReplay }>(rig.app, path);

    expect({
      minutes: hook.rows.map((r) => r.minutes).sort((a, b) => a - b),
      current: hook.rows.filter((r) => r.current).map((r) => ({ minutes: r.minutes, notifies: r.notifies, nearMisses: r.nearMisses.count })),
    }).toEqual({ minutes: [1, 2, 5, 7, 10, 15, 20, 30], current: [{ minutes: 7, notifies: 1, nearMisses: 1 }] });
  });
});

import { utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Notice } from '../core/live';
import type { SessionDetailResponse } from '../server/app';
import { loadHookLog } from '../server/hookLog';
import {
  assistant,
  detailPath,
  fixtureDirs,
  getJson,
  humanPrompt,
  jsonl,
  SEC,
  taskNotification,
  toolResult,
  toolUse,
  type Dirs,
} from './jsonl';
import {
  appendLines,
  closeRigs,
  deadline,
  LIVE_NOW,
  liveOf,
  nextHookRecord,
  nextLive,
  openEvents,
  seedSettings,
  sendJson,
  sessionDirs,
  startRig,
  stopRig,
  waitingLines,
  type LiveRig,
} from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec Behaviour 29, 30 and 31 on the running app. A pending notify is due N minutes after the
// end-of-turn request that opened the away gap; a human prompt cancels it; the cancel button
// cancels it for that away gap only; fired, cancelled and missed notifies go to the hook log; a
// notify that came due while the server was down is "missed", never fired late. Ruling 3, as revised
// by Ruling 16: the clock is frozen at LIVE_NOW and runs on from there (Date only; the server's
// timers stay real); every expected time is an offset from a transcript time the test wrote.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

/** A session waiting for the user since `end`, with the notify hook on with N minutes. */
async function waitingRig(end: number, notifyMinutes: number): Promise<LiveRig> {
  const dirs = await sessionDirs(end, ...waitingLines(end));
  await seedSettings(dirs.homeDir, { notifyOn: true, notifyMinutes });
  return startRig(dirs);
}

describe('notify hook on the server', () => {
  it('starts a pending notify due N minutes after the end-of-turn request that opened the away gap', async () => {
    const end = LIVE_NOW - 30 * SEC;
    const rig = await waitingRig(end, 10);

    const body = await liveOf(rig.app);

    expect(body.cards[0]?.notifyDue).toBe(end + 10 * MIN);
  });

  // A background task's notification wakes the agent, which ends its turn again 1 s later.
  it('does not restart the pending notify when a wakeup ends its turn again', async () => {
    const end = LIVE_NOW - MIN;
    const dirs = await sessionDirs(
      end + 6 * SEC,
      humanPrompt(end - 20 * SEC),
      assistant({
        id: 'msg_bg',
        at: end - 15 * SEC,
        stop: 'tool_use',
        usage: { write1h: 100_000 },
        content: [toolUse('toolu_bg', 'Bash', { command: 'make', run_in_background: true })],
      }),
      toolResult(end - 14 * SEC, 'toolu_bg'),
      assistant({ id: 'msg_end', at: end, stop: 'end_turn', usage: { read: 100_000 } }),
      taskNotification(end + 5 * SEC, 'toolu_bg'),
      assistant({ id: 'msg_wake', at: end + 6 * SEC, stop: 'end_turn', usage: { read: 100_000 } }),
    );
    await seedSettings(dirs.homeDir, { notifyOn: true, notifyMinutes: 10 });
    const rig = await startRig(dirs);

    const body = await liveOf(rig.app);

    expect(body.cards[0]?.notifyDue).toBe(end + 10 * MIN);
  });

  // AC5: a typed prompt within the minute means no notify.
  it('starts no pending notify when a typed prompt followed the end of turn', async () => {
    const end = LIVE_NOW - 30 * SEC;
    const dirs = await sessionDirs(end + 20 * SEC, ...waitingLines(end), humanPrompt(end + 20 * SEC));
    await seedSettings(dirs.homeDir, { notifyOn: true, notifyMinutes: 1 });
    const rig = await startRig(dirs);

    const body = await liveOf(rig.app);

    expect(body.cards.map((c) => c.notifyDue)).toEqual([null]);
  });

  it('cancels the pending notify when a typed prompt is appended', async () => {
    const end = LIVE_NOW - 10 * SEC;
    const rig = await waitingRig(end, 10);
    expect((await liveOf(rig.app)).cards[0]?.notifyDue).toBe(end + 10 * MIN);
    const cleared = nextLive(rig.live, (s) => s.cards[0]?.notifyDue === null);

    await appendLines(rig, LIVE_NOW, humanPrompt(LIVE_NOW));
    const snapshot = await deadline(6_000, cleared, 'the card after a typed prompt');

    expect(snapshot.cards[0]?.notifyDue).toBeNull();
  }, 15_000);

  it('records the cancel by a typed prompt in the hook log', async () => {
    const end = LIVE_NOW - 10 * SEC;
    const rig = await waitingRig(end, 10);
    const cleared = nextLive(rig.live, (s) => s.cards[0]?.notifyDue === null);

    await appendLines(rig, LIVE_NOW, humanPrompt(LIVE_NOW));
    await deadline(6_000, cleared, 'the card after a typed prompt');

    const records = await loadHookLog(rig.homeDir);
    expect(records.filter((r) => r.sessionId === 'sess-1').map((r) => ({ kind: r.kind, awayStart: r.awayStart }))).toEqual([
      { kind: 'cancelled', awayStart: end },
    ]);
  }, 15_000);

  // Behaviour 30: switched on while an away gap is open, the timer still counts from the away gap's start.
  it('counts from the away gap start when the hook is switched on while the away gap is open', async () => {
    const end = LIVE_NOW - 2 * MIN;
    const rig = await startRig(await sessionDirs(end, ...waitingLines(end)));
    await sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify({ notifyOn: true, notifyMinutes: 10 }));

    const body = await liveOf(rig.app);

    expect(body.cards[0]?.notifyDue).toBe(end + 10 * MIN);
  });

  // Behaviour 30: an away gap older than N gets no notify (Ruling 10).
  it('starts no notify for an away gap older than N when the hook is switched on', async () => {
    const end = LIVE_NOW - 20 * MIN;
    const rig = await startRig(await sessionDirs(end, ...waitingLines(end)));
    await sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify({ notifyOn: true, notifyMinutes: 10 }));

    const body = await liveOf(rig.app);

    expect(body.cards.map((c) => c.notifyDue)).toEqual([null]);
  });

  // A notify that fired leaves no pending one either, so the old gap is watched for a fire. sess-1's away
  // gap is 20 minutes old; sess-2's notify comes due 4 s after LIVE_NOW under N = 10. An overdue fire of
  // sess-1 would be pushed before sess-2's (Ruling 19).
  it('fires no notify for an away gap older than N when the hook is switched on, before a younger gap fires', async () => {
    const oldEnd = LIVE_NOW - 20 * MIN;
    const youngEnd = LIVE_NOW - 10 * MIN + 4 * SEC;
    const rig = await startRig(await twoSessionDirs(oldEnd, youngEnd));
    const events = await openEvents(rig.app);
    await sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify({ notifyOn: true, notifyMinutes: 10 }));

    const first = await deadline(10_000, events.next((e) => e.event === 'notify'), 'the first notify event');

    expect((JSON.parse(first.data) as Notice).sessionId).toBe('sess-2');
  }, 20_000);

  // Behaviour 30, as ruled: lowering N mid away gap keeps the pending notify counting from the away gap's start.
  it('moves the pending notify to N minutes after the away gap start when N is lowered', async () => {
    const end = LIVE_NOW - 2 * MIN;
    const rig = await waitingRig(end, 10);
    await sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify({ notifyMinutes: 5 }));

    const body = await liveOf(rig.app);

    expect(body.cards[0]?.notifyDue).toBe(end + 5 * MIN);
  });

  // Away for 5 minutes with N = 10, then N = 3: the notify is overdue under the new N and fires, never dropped (Ruling 18).
  it('fires the pending notify when N is lowered below the time already away', async () => {
    const rig = await waitingRig(LIVE_NOW - 5 * MIN, 10);
    const events = await openEvents(rig.app);
    await sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify({ notifyMinutes: 3 }));

    const fired = await deadline(5_000, events.next((e) => e.event === 'notify'), 'the notify event');

    expect((JSON.parse(fired.data) as Notice).sessionId).toBe('sess-1');
  }, 15_000);

  // sess-1's away gap opened 20 minutes before LIVE_NOW and closed with a typed prompt 5 minutes later, while
  // no server ran and before its notify was due under N = 10. sess-2's gap stays open and comes due 4 s after
  // LIVE_NOW under N = 3, so a fire of sess-1 on the change of N would be pushed before it (Ruling 21).
  it('gives an away gap closed before its notify was due nothing when N is lowered', async () => {
    const closedEnd = LIVE_NOW - 20 * MIN;
    const openEnd = LIVE_NOW - 3 * MIN + 4 * SEC;
    const dirs = await closedAndOpenDirs(closedEnd, openEnd);
    await seedSettings(dirs.homeDir, { notifyOn: true, notifyMinutes: 10 });
    const rig = await startRig(dirs);
    const events = await openEvents(rig.app);
    await sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify({ notifyMinutes: 3 }));

    const first = await deadline(10_000, events.next((e) => e.event === 'notify'), 'the first notify event');
    const records = await loadHookLog(rig.homeDir);
    const detail = await getJson<SessionDetailResponse>(rig.app, detailPath('sess-1'));

    expect({
      firstNotify: (JSON.parse(first.data) as Notice).sessionId,
      hookLog: records.filter((r) => r.sessionId === 'sess-1'),
      timeline: detail.notifies,
    }).toEqual({ firstNotify: 'sess-2', hookLog: [], timeline: [] });
  }, 20_000);
});

/** sess-1's away gap from closedEnd closed by a typed prompt 5 minutes later; sess-2 waiting since openEnd; each file last written at its last line. */
async function closedAndOpenDirs(closedEnd: number, openEnd: number): Promise<Dirs> {
  const closedAt = closedEnd + 5 * MIN;
  const dirs = await fixtureDirs({
    'proj-a/sess-1.jsonl': jsonl(...waitingLines(closedEnd), humanPrompt(closedAt)),
    'proj-a/sess-2.jsonl': jsonl(...waitingLines(openEnd)),
  });
  await utimes(join(dirs.logDir, 'proj-a/sess-1.jsonl'), new Date(closedAt), new Date(closedAt));
  await utimes(join(dirs.logDir, 'proj-a/sess-2.jsonl'), new Date(openEnd), new Date(openEnd));
  return dirs;
}

/** Two sessions of proj-a waiting for the user, sess-1 since oldEnd and sess-2 since youngEnd, each file last written then. */
async function twoSessionDirs(oldEnd: number, youngEnd: number): Promise<Dirs> {
  const dirs = await fixtureDirs({
    'proj-a/sess-1.jsonl': jsonl(...waitingLines(oldEnd)),
    'proj-a/sess-2.jsonl': jsonl(...waitingLines(youngEnd)),
  });
  await utimes(join(dirs.logDir, 'proj-a/sess-1.jsonl'), new Date(oldEnd), new Date(oldEnd));
  await utimes(join(dirs.logDir, 'proj-a/sess-2.jsonl'), new Date(youngEnd), new Date(youngEnd));
  return dirs;
}

describe('notify fire', () => {
  // N = 1 and the turn ended 57.5 s before LIVE_NOW: the notify comes due 2.5 s after the clock is set, with a tab open.
  async function firedRig(): Promise<{ rig: LiveRig; notice: Notice }> {
    const rig = await waitingRig(LIVE_NOW - MIN + 2_500, 1);
    const events = await openEvents(rig.app);
    const fired = await deadline(8_000, events.next((e) => e.event === 'notify'), 'the notify event');
    return { rig, notice: JSON.parse(fired.data) as Notice };
  }

  /** The open tab's report of whether it showed the notification just fired for sess-1. */
  const report = (rig: LiveRig, shown: boolean) =>
    sendJson(rig.app, 'POST', '/api/live/notified', JSON.stringify({ sessionId: 'sess-1', shown }));

  it('pushes the fired notify to the open tab', async () => {
    const { notice } = await firedRig();

    expect({ sessionId: notice.sessionId, project: notice.project }).toEqual({ sessionId: 'sess-1', project: 'proj-a' });
  }, 15_000);

  // Behaviour 31: every fired notify is listed in that session's timeline, from the hook log. Data flow
  // "Notify fire" step 3: the tab reports that it showed the notification, which answers once the fire is recorded.
  it('lists the fired notify, delivered, in the session timeline', async () => {
    const { rig } = await firedRig();
    await report(rig, true);

    const detail = await getJson<SessionDetailResponse>(rig.app, detailPath('sess-1'));

    expect(detail.notifies.map((n) => ({ kind: n.kind, delivered: n.delivered }))).toEqual([{ kind: 'fired', delivered: true }]);
  }, 15_000);

  // Behaviour 32 and Data flow "Notify fire" step 3, as ruled: a tab open with permission refused reports
  // that it did not show the notification, and the fire is recorded "not delivered".
  const reports: { shown: boolean }[] = [{ shown: true }, { shown: false }];

  it.each(reports)('records the fired notify delivered $shown when the open tab reports shown $shown', async ({ shown }) => {
    const { rig } = await firedRig();
    const response = await report(rig, shown);

    const detail = await getJson<SessionDetailResponse>(rig.app, detailPath('sess-1'));

    expect({
      status: response.status,
      notifies: detail.notifies.map((n) => ({ kind: n.kind, delivered: n.delivered, tabOpen: n.tabOpen })),
    }).toEqual({ status: 200, notifies: [{ kind: 'fired', delivered: shown, tabOpen: true }] });
  }, 15_000);

  // The server waits a bounded time for the tab's report; the bound is not specified (Ruling 17).
  it('records the fired notify not delivered, with a tab open, when the open tab reports nothing', async () => {
    const { rig } = await firedRig();

    const fired = await deadline(20_000, nextHookRecord(rig.homeDir, (r) => r.kind === 'fired'), 'the fired record');

    expect({ sessionId: fired.sessionId, delivered: fired.delivered, tabOpen: fired.tabOpen }).toEqual({
      sessionId: 'sess-1',
      delivered: false,
      tabOpen: true,
    });
  }, 35_000);

  // Behaviour 31: with no tab open, the record reads "not delivered: no tab open". Nothing subscribes here.
  it('records the fired notify not delivered, with no tab open, when no tab is open', async () => {
    const rig = await waitingRig(LIVE_NOW - MIN + 2_500, 1);

    const fired = await deadline(20_000, nextHookRecord(rig.homeDir, (r) => r.kind === 'fired'), 'the fired record');

    expect({ sessionId: fired.sessionId, delivered: fired.delivered, tabOpen: fired.tabOpen }).toEqual({
      sessionId: 'sess-1',
      delivered: false,
      tabOpen: false,
    });
  }, 30_000);

  // Data flow "Notify fire" step 2 and Behaviour 30: the server stops before any tab reports; the fire is
  // still recorded, once, and a restart over the same folders does not record it missed (Ruling 22).
  it('records the fired notify once, not delivered with a tab open, when the server stops before any tab reports', async () => {
    const { rig } = await firedRig();
    stopRig(rig);
    await deadline(20_000, nextHookRecord(rig.homeDir, (r) => r.kind === 'fired'), 'the fired record');
    await startRig(rig);

    const records = await loadHookLog(rig.homeDir);

    expect(
      records
        .filter((r) => r.sessionId === 'sess-1')
        .map((r) => ({ kind: r.kind, awayStart: r.awayStart, delivered: r.delivered, tabOpen: r.tabOpen })),
    ).toEqual([{ kind: 'fired', awayStart: LIVE_NOW - MIN + 2_500, delivered: false, tabOpen: true }]);
  }, 35_000);
});

describe('missed notify', () => {
  // The turn ended 20 minutes before LIVE_NOW with N = 10 and the hook on for an hour: due 10 minutes before, while no server ran.
  it('records a notify that came due while the server was down as missed', async () => {
    const rig = await waitingRig(LIVE_NOW - 20 * MIN, 10);

    const records = rig.live.records('sess-1');

    expect(records.map((r) => r.kind)).toEqual(['missed']);
  });

  it('leaves no pending notify for an away gap whose notify came due while the server was down', async () => {
    const rig = await waitingRig(LIVE_NOW - 20 * MIN, 10);

    const body = await liveOf(rig.app);

    expect(body.cards.map((c) => c.notifyDue)).toEqual([null]);
  });

  it('lists the missed notify in the session timeline', async () => {
    const rig = await waitingRig(LIVE_NOW - 20 * MIN, 10);

    const detail = await getJson<SessionDetailResponse>(rig.app, detailPath('sess-1'));

    expect(detail.notifies.map((n) => n.kind)).toEqual(['missed']);
  });
});

describe('POST /api/live/cancel', () => {
  const cancel = (rig: LiveRig, body: string) => sendJson(rig.app, 'POST', '/api/live/cancel', body);
  const end = LIVE_NOW - 30 * SEC;

  it('answers 200 ok to a cancel of a pending notify', async () => {
    const rig = await waitingRig(end, 10);

    const response = await cancel(rig, JSON.stringify({ sessionId: 'sess-1' }));

    expect({ status: response.status, body: (await response.json()) as unknown }).toEqual({ status: 200, body: { ok: true } });
  });

  it('clears the pending notify from the card', async () => {
    const rig = await waitingRig(end, 10);
    await cancel(rig, JSON.stringify({ sessionId: 'sess-1' }));

    const body = await liveOf(rig.app);

    expect(body.cards.map((c) => c.notifyDue)).toEqual([null]);
  });

  it('records the cancel in the hook log', async () => {
    const rig = await waitingRig(end, 10);

    await cancel(rig, JSON.stringify({ sessionId: 'sess-1' }));

    const records = await loadHookLog(rig.homeDir);
    expect(records.map((r) => ({ kind: r.kind, sessionId: r.sessionId, awayStart: r.awayStart, dueAt: r.dueAt }))).toEqual([
      { kind: 'cancelled', sessionId: 'sess-1', awayStart: end, dueAt: end + 10 * MIN },
    ]);
  });

  // AC6: no notify fires for that away gap; on start the server rebuilds pending notifies from the transcripts and the hook log.
  it('starts no notify for the cancelled away gap after a restart', async () => {
    const rig = await waitingRig(end, 10);
    await cancel(rig, JSON.stringify({ sessionId: 'sess-1' }));
    stopRig(rig);
    const restarted = await startRig(rig);

    const body = await liveOf(restarted.app);

    expect(body.cards.map((c) => c.notifyDue)).toEqual([null]);
  });

  it('answers 404 when no notify is pending', async () => {
    const rig = await startRig(await sessionDirs(end, ...waitingLines(end)));

    const response = await cancel(rig, JSON.stringify({ sessionId: 'sess-1' }));

    expect(response.status).toBe(404);
  });

  it('answers 404 to a second cancel of the same away gap', async () => {
    const rig = await waitingRig(end, 10);
    await cancel(rig, JSON.stringify({ sessionId: 'sess-1' }));

    const response = await cancel(rig, JSON.stringify({ sessionId: 'sess-1' }));

    expect(response.status).toBe(404);
  });

  // Ruling 6: the spec states the status only.
  const badBodies: { name: string; body: string }[] = [
    { name: 'missing sessionId', body: '{}' },
    { name: 'a null sessionId', body: '{"sessionId":null}' },
    { name: 'a numeric sessionId', body: '{"sessionId":42}' },
    { name: 'an array', body: '["sess-1"]' },
  ];

  it.each(badBodies)('answers 400 to a cancel whose body is $name', async ({ body }) => {
    const rig = await waitingRig(end, 10);

    const response = await cancel(rig, body);

    expect(response.status).toBe(400);
  });

  it('keeps the pending notify after a rejected cancel', async () => {
    const rig = await waitingRig(end, 10);
    await cancel(rig, '{"sessionId":42}');

    const body = await liveOf(rig.app);

    expect(body.cards[0]?.notifyDue).toBe(end + 10 * MIN);
  });
});

import { utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveSnapshot } from '../server/live';
import { loadHistory } from '../server/history';
import { assistant, fixtureDirs, HOUR, humanPrompt, jsonl, T0 } from './jsonl';
import {
  appendLines,
  closeRigs,
  deadline,
  endTurnAppend,
  LIVE_NOW,
  liveOf,
  liveReq,
  nextLive,
  openEvents,
  seedSettings,
  sendJson,
  sessionDirs,
  startRig,
  workingLines,
} from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec Behaviour 23, 26 and 28 on the running app (buildApp over a temporary log folder and home
// folder). Ruling 3, as revised by Ruling 16: the clock is frozen at LIVE_NOW and runs on from there
// (Date only; timers stay real, because the criteria measure latency through the real watcher);
// transcript times and file modification times are offsets from LIVE_NOW, and assertions use only
// those offsets.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

const waiting = (snapshot: LiveSnapshot): boolean => snapshot.cards[0]?.state === 'waiting';

describe('live view on the server', () => {
  // AC1: a tool-use request 2 minutes old that wrote 1-hour cache tokens; the card is there on start.
  it('shows agent working with a 1-hour window on start for a tool-use request two minutes old', async () => {
    const last = LIVE_NOW - 2 * MIN;
    const rig = await startRig(await sessionDirs(last, ...workingLines(last)));

    const body = await liveOf(rig.app);

    const card = body.cards[0];
    expect({ state: card?.state, window: card?.window, lastTs: card?.lastTs, expiresAt: card?.expiresAt }).toEqual({
      state: 'working',
      window: '1h',
      lastTs: last,
      expiresAt: last + HOUR,
    });
  });

  // Behaviour 23: the whole transcript is read, so the last request inherits the 5-minute window of an earlier writer.
  it('rebuilds the window from the whole transcript on start', async () => {
    const last = LIVE_NOW - MIN;
    const rig = await startRig(
      await sessionDirs(
        last,
        humanPrompt(last - 3 * MIN),
        assistant({ id: 'msg_1', at: last - 2 * MIN, usage: { write5m: 50_000 } }),
        assistant({ id: 'msg_2', at: last, usage: { read: 50_000 } }),
      ),
    );

    const body = await liveOf(rig.app);

    expect({ window: body.cards[0]?.window, expiresAt: body.cards[0]?.expiresAt }).toEqual({ window: '5m', expiresAt: last + 5 * MIN });
  });

  // AC2 and Behaviour 23: with no transcript changed within its window there is no card.
  it('shows no card when no transcript changed within its window', async () => {
    const old = LIVE_NOW - 2 * HOUR;
    const rig = await startRig(await sessionDirs(old, ...workingLines(old)));

    const body = await liveOf(rig.app);

    expect(body.cards).toEqual([]);
  });

  // Behaviour 23: a session is live when its transcript or one of its subagent run files changed.
  it('takes a session activity from its newest subagent run file', async () => {
    const parent = 'proj-a/sess-1.jsonl';
    const run = 'proj-a/sess-1/subagents/agent-a1.jsonl';
    const dirs = await fixtureDirs({
      [parent]: jsonl(liveReq('msg_1', T0, { write1h: 1_000 })),
      [run]: jsonl(liveReq('msg_a', T0 + MIN, { write1h: 1_000 })),
    });
    await utimes(join(dirs.logDir, parent), new Date(T0), new Date(T0));
    await utimes(join(dirs.logDir, run), new Date(T0 + 5 * MIN), new Date(T0 + 5 * MIN));

    const history = await loadHistory(dirs.logDir, dirs.homeDir);

    expect(history.activity['sess-1']).toBe(T0 + 5 * MIN);
  });

  // AC3 and Behaviour 26: file watching is always on; a card reflects a transcript write within 5 seconds.
  it('changes the card within 5 seconds of a transcript append', async () => {
    const last = LIVE_NOW - 2 * MIN;
    const rig = await startRig(await sessionDirs(last, ...workingLines(last)));
    const changed = nextLive(rig.live, waiting);

    await appendLines(rig, LIVE_NOW, ...endTurnAppend(LIVE_NOW));
    const snapshot = await deadline(5_000, changed, 'the card after a transcript append');

    expect(snapshot.cards[0]?.state).toBe('waiting');
  }, 15_000);

  // AC3 and Behaviour 26: with the hook route on, a card reflects a hook event within 1 second.
  it('changes the card within 1 second of a hook event with the hook route on', async () => {
    const last = LIVE_NOW - 2 * MIN;
    const dirs = await sessionDirs(last, ...workingLines(last));
    await seedSettings(dirs.homeDir, { hookRoute: true });
    const rig = await startRig(dirs);
    const changed = nextLive(rig.live, waiting);

    await appendLines(rig, LIVE_NOW, ...endTurnAppend(LIVE_NOW));
    await sendJson(rig.app, 'POST', '/api/hook', JSON.stringify({ session_id: 'sess-1', hook_event_name: 'Stop' }));
    const snapshot = await deadline(1_000, changed, 'the card after a hook event');

    expect(snapshot.cards[0]?.state).toBe('waiting');
  }, 10_000);

  // Behaviour 26: the transcripts are the source of truth; a hook event only makes the watcher read early.
  it('keeps the state read from the transcript when a Stop hook event arrives', async () => {
    const last = LIVE_NOW - 2 * MIN;
    const dirs = await sessionDirs(last, ...workingLines(last));
    await seedSettings(dirs.homeDir, { hookRoute: true });
    const rig = await startRig(dirs);
    await sendJson(rig.app, 'POST', '/api/hook', JSON.stringify({ session_id: 'sess-1', hook_event_name: 'Stop' }));

    const body = await liveOf(rig.app);

    expect(body.cards[0]?.state).toBe('working');
  });
});

describe('GET /api/live/events', () => {
  // Behaviour 28: live state is pushed to the tab by server-sent events.
  it('serves the stream as text/event-stream', async () => {
    const last = LIVE_NOW - MIN;
    const rig = await startRig(await sessionDirs(last, ...workingLines(last)));

    const events = await openEvents(rig.app);

    expect({ status: events.response.status, eventStream: (events.response.headers.get('content-type') ?? '').includes('text/event-stream') }).toEqual({
      status: 200,
      eventStream: true,
    });
  });

  it('sends a live event with the snapshot on connect', async () => {
    const last = LIVE_NOW - MIN;
    const rig = await startRig(await sessionDirs(last, ...workingLines(last)));
    const events = await openEvents(rig.app);

    const first = await deadline(2_000, events.next((e) => e.event === 'live'), 'the live event on connect');

    const snapshot = JSON.parse(first.data) as LiveSnapshot;
    expect(snapshot.cards.map((c) => c.sessionId)).toEqual(['sess-1']);
  });
});

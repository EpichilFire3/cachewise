import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HookOutcome, Receipt } from '../core/statusLine';
import type { LiveSnapshot } from '../server/live';
import {
  appendLines,
  closeRigs,
  deadline,
  endTurnAppend,
  LIVE_NOW,
  liveOf,
  nextLive,
  openEvents,
  seedSettings,
  sendJson,
  sessionDirs,
  SESSION_ID,
  startRig,
  stopRig,
  workingLines,
  type LiveRig,
} from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec cachewise-others Addendum 1, Behaviour 32 and 33 (the server remembers, in memory only, the last hook
// post that carried a session id: when it arrived, the id and its outcome "read early", "ignored, route off"
// or "no such session"; a new post replaces it; a restart forgets it; it arrives with the live state, so an
// open Settings page changes without a reload), Failure 45 (a post with no usable session id, missing or not
// letters, digits, `_` and `-`, changes nothing) and Failure 46 (a body over 16 KB gets 413 and changes
// nothing). The real app over a temporary log folder holding the live session sess-1; the clock is frozen at
// LIVE_NOW and runs on (Date only), as liveServer.test.ts does. 16 KB is tested at 16,000 bytes and 16,385
// bytes (ledger Ruling S2).

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

const STOP_BODY = JSON.stringify({ session_id: SESSION_ID, hook_event_name: 'Stop' });

/** A log folder whose session sess-1 is live (a tool use two minutes ago), the hook route as given. */
async function liveRig(hookRoute: boolean): Promise<LiveRig> {
  const last = LIVE_NOW - 2 * MIN;
  const dirs = await sessionDirs(last, ...workingLines(last));
  await seedSettings(dirs.homeDir, { hookRoute });
  return startRig(dirs);
}

const postHook = (rig: LiveRig, body: string) => sendJson(rig.app, 'POST', '/api/hook', body);

/** A JSON hook body of exactly `bytes` bytes (ASCII), naming sess-1, padded with an extra field. */
function paddedHookBody(bytes: number): string {
  const fields = { session_id: SESSION_ID, hook_event_name: 'Stop' };
  const bare = JSON.stringify({ ...fields, pad: '' });
  return JSON.stringify({ ...fields, pad: 'x'.repeat(bytes - bare.length) });
}

interface Seen {
  sessionId: string | null;
  outcome: string | null;
  arrivedDuringThePost: boolean;
}

/** The hook receipt the live state serves after one post, and whether its time falls within that post. */
async function receiptAfterPost(rig: LiveRig, body: string): Promise<Seen> {
  const before = Date.now();
  await postHook(rig, body);
  const after = Date.now();
  const hook: Receipt<HookOutcome> | null = (await liveOf(rig.app)).receipts.hook;
  return {
    sessionId: hook?.sessionId ?? null,
    outcome: hook?.outcome ?? null,
    arrivedDuringThePost: hook !== null && hook.at >= before && hook.at <= after,
  };
}

describe('hook receipt', () => {
  // Behaviour 33: "No hook received since cachewise started at <HH:MM>" needs the start time and no receipt.
  it('serves no hook receipt and the start time before any hook post', async () => {
    const before = Date.now();
    const rig = await liveRig(true);
    const after = Date.now();

    const { receipts } = await liveOf(rig.app);

    expect({ hook: receipts.hook, startedWhenTheServerStarted: receipts.startedAt >= before && receipts.startedAt <= after }).toEqual({
      hook: null,
      startedWhenTheServerStarted: true,
    });
  });

  // Behaviour 32: "read early" (the hook route is on and the session is known).
  it('records a read early hook receipt for a known session with the hook route on', async () => {
    const rig = await liveRig(true);

    const seen = await receiptAfterPost(rig, STOP_BODY);

    expect(seen).toEqual({ sessionId: SESSION_ID, outcome: 'read early', arrivedDuringThePost: true });
  });

  it('records ignored, route off for a known session with the hook route off', async () => {
    const rig = await liveRig(false);

    const seen = await receiptAfterPost(rig, STOP_BODY);

    expect(seen).toEqual({ sessionId: SESSION_ID, outcome: 'ignored, route off', arrivedDuringThePost: true });
  });

  // Failure 45: "A hook post for an unknown session leaves the hook receipt reading "no such session"."
  it('records no such session for a hook post naming an unknown session', async () => {
    const rig = await liveRig(true);

    const seen = await receiptAfterPost(rig, JSON.stringify({ session_id: 'no-such-session', hook_event_name: 'Stop' }));

    expect(seen).toEqual({ sessionId: 'no-such-session', outcome: 'no such session', arrivedDuringThePost: true });
  });

  // Behaviour 32: "A new post replaces it."
  it('replaces the hook receipt with the next post', async () => {
    const rig = await liveRig(true);
    await postHook(rig, JSON.stringify({ session_id: 'other-session', hook_event_name: 'Stop' }));

    const seen = await receiptAfterPost(rig, STOP_BODY);

    expect(seen).toEqual({ sessionId: SESSION_ID, outcome: 'read early', arrivedDuringThePost: true });
  });

  // Behaviour 32: "A restart forgets it." Technical constraint: never kept past a restart.
  it('forgets the hook receipt after a restart', async () => {
    const rig = await liveRig(true);
    await postHook(rig, STOP_BODY);
    stopRig(rig);
    const restarted = await startRig(rig);

    const { receipts } = await liveOf(restarted.app);

    expect(receipts.hook).toBeNull();
  });

  // Failure 45: a post with no usable session id (missing, or not letters, digits, `_` and `-`) changes
  // nothing. Ledger Ruling S4: an empty id is not usable.
  const unusable: { name: string; body: string }[] = [
    { name: 'no session_id key', body: '{"hook_event_name":"Stop"}' },
    { name: 'a null session_id', body: '{"session_id":null,"hook_event_name":"Stop"}' },
    { name: 'a numeric session_id', body: '{"session_id":42,"hook_event_name":"Stop"}' },
    { name: 'an empty session_id', body: '{"session_id":"","hook_event_name":"Stop"}' },
    { name: 'a session_id holding a space', body: '{"session_id":"sess 1","hook_event_name":"Stop"}' },
    { name: 'a session_id holding a full stop', body: '{"session_id":"sess.1","hook_event_name":"Stop"}' },
    { name: 'a session_id holding a shell substitution', body: '{"session_id":"$(id)","hook_event_name":"Stop"}' },
    { name: 'a body that is not JSON', body: 'not json{' },
    { name: 'an array body', body: '[]' },
  ];

  it.each(unusable)('changes nothing for a hook post with $name', async ({ body }) => {
    const rig = await liveRig(true);
    await postHook(rig, body);

    const { receipts } = await liveOf(rig.app);

    expect(receipts.hook).toBeNull();
  });

  // Behaviour 33: "The line arrives with the live state, so it changes on an open Settings page when a hook
  // arrives, without a reload." The live state reaches a tab as the live event of GET /api/live/events.
  it('pushes the hook receipt to an open tab with the live state', async () => {
    const rig = await liveRig(true);
    const events = await openEvents(rig.app);
    const pushed = events.next((e) => e.event === 'live' && (JSON.parse(e.data) as LiveSnapshot).receipts.hook !== null);

    await postHook(rig, STOP_BODY);
    const event = await deadline(2_000, pushed, 'the live event after a hook post');

    const hook = (JSON.parse(event.data) as LiveSnapshot).receipts.hook;
    expect({ sessionId: hook?.sessionId, outcome: hook?.outcome }).toEqual({ sessionId: SESSION_ID, outcome: 'read early' });
  });

  // Behaviour 33: "Given no hook snippet pasted, when a turn ends, then the Live card still refreshes and the
  // line still says no hook was received."
  it('keeps no hook receipt when the log folder changes and no hook is posted', async () => {
    const rig = await liveRig(true);
    const refreshed = nextLive(rig.live, (s) => s.cards[0]?.state === 'waiting');

    await appendLines(rig, LIVE_NOW, ...endTurnAppend(LIVE_NOW));
    const snapshot = await deadline(5_000, refreshed, 'the card after a transcript append');

    expect(snapshot.receipts.hook).toBeNull();
  }, 15_000);
});

describe('POST /api/hook body size', () => {
  // Failure 46: "A body over 16 KB on /api/statusline or /api/hook gets status 413"; the bundle's answer shape.
  it('answers 413 body too large to a hook body of 16,385 bytes', async () => {
    const rig = await liveRig(true);

    const response = await postHook(rig, paddedHookBody(16_385));

    expect({ status: response.status, body: (await response.json()) as unknown }).toEqual({ status: 413, body: { error: 'body too large' } });
  });

  // Failure 46: "... and changes nothing (no report, no receipt, no re-read)."
  it('records no hook receipt for a hook body of 16,385 bytes', async () => {
    const rig = await liveRig(true);
    await postHook(rig, paddedHookBody(16_385));

    const { receipts } = await liveOf(rig.app);

    expect(receipts.hook).toBeNull();
  });

  it('accepts a hook body of 16,000 bytes', async () => {
    const rig = await liveRig(false);

    const response = await postHook(rig, paddedHookBody(16_000));

    const { receipts } = await liveOf(rig.app);
    expect({ status: response.status, outcome: receipts.hook?.outcome }).toEqual({ status: 200, outcome: 'ignored, route off' });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveSnapshot } from '../server/live';
import { closeRigs, deadline, LIVE_NOW, liveOf, openEvents, seedSettings, sendJson, sessionDirs, SESSION_ID, startRig, stopRig, workingLines, type LiveRig } from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec e3-landing-and-setup Behaviour 29 and 30, Failure 43 and 47 and the constraint on the receipts: the live
// state names the time of each route's first post with a usable session id, null until there is one, unmoved by a
// later post and forgotten by a restart. The real app over a log folder holding the live session sess-1; the
// clock starts at LIVE_NOW and runs on (Date only), as in hookReceipt.test.ts.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

interface PostedRoute {
  route: string;
  path: string;
  /** The fields of the body besides the session id. */
  fields: Record<string, unknown>;
  hookRoute: boolean;
  receipt: 'hook' | 'statusLine';
  first: 'firstHookAt' | 'firstStatusLineAt';
  other: 'firstHookAt' | 'firstStatusLineAt';
}

const STATUS_LINE: PostedRoute = {
  route: 'the status line route',
  path: '/api/statusline',
  fields: { prompt_cache: { ttl: '1h', warm: true } },
  hookRoute: false,
  receipt: 'statusLine',
  first: 'firstStatusLineAt',
  other: 'firstHookAt',
};

const HOOK_ON: PostedRoute = {
  route: 'the hook route, its setting on',
  path: '/api/hook',
  fields: { hook_event_name: 'Stop' },
  hookRoute: true,
  receipt: 'hook',
  first: 'firstHookAt',
  other: 'firstStatusLineAt',
};

const HOOK_OFF: PostedRoute = { ...HOOK_ON, route: 'the hook route, its setting off', hookRoute: false };

const ROUTES = [STATUS_LINE, HOOK_ON, HOOK_OFF];

/** A log folder whose session sess-1 is live (a tool use two minutes ago), the hook route as given. */
async function liveRig(hookRoute: boolean): Promise<LiveRig> {
  const last = LIVE_NOW - 2 * MIN;
  const dirs = await sessionDirs(last, ...workingLines(last));
  await seedSettings(dirs.homeDir, { hookRoute });
  return startRig(dirs);
}

/** Posts the body and answers whether a time falls within that post. */
async function post(rig: LiveRig, { path, fields }: PostedRoute, sessionId: unknown = SESSION_ID): Promise<(at: number | null | undefined) => boolean> {
  const before = Date.now();
  await sendJson(rig.app, 'POST', path, JSON.stringify({ ...fields, session_id: sessionId }));
  const after = Date.now();
  return (at) => typeof at === 'number' && at >= before && at <= after;
}

describe('the time of the first post', () => {
  it('names no first post before there is one', async () => {
    const rig = await liveRig(true);

    const { receipts } = await liveOf(rig.app);

    expect({ hook: receipts.firstHookAt, statusLine: receipts.firstStatusLineAt }).toEqual({ hook: null, statusLine: null });
  });

  it.each(ROUTES)('records the time of the first post to $route', async (to) => {
    const rig = await liveRig(to.hookRoute);
    const within = await post(rig, to);

    const { receipts } = await liveOf(rig.app);

    expect(within(receipts[to.first])).toBe(true);
  });

  it.each(ROUTES)('keeps the first time after a later post to $route', async (to) => {
    const rig = await liveRig(to.hookRoute);
    const withinFirst = await post(rig, to);
    vi.setSystemTime(LIVE_NOW + 5 * MIN);
    const withinLater = await post(rig, to);

    const { receipts } = await liveOf(rig.app);

    expect({ first: withinFirst(receipts[to.first]), last: withinLater(receipts[to.receipt]?.at) }).toEqual({ first: true, last: true });
  });

  it.each([STATUS_LINE, HOOK_ON])("leaves the other route's first time null after a post to $route", async (to) => {
    const rig = await liveRig(to.hookRoute);
    await post(rig, to);

    const { receipts } = await liveOf(rig.app);

    expect(receipts[to.other]).toBeNull();
  });

  // Failure 42: such a route is connected, with a warning.
  it.each(ROUTES)('counts a first post to $route naming a session the log folder lacks', async (to) => {
    const rig = await liveRig(to.hookRoute);
    const within = await post(rig, to, 'no-such-session');

    const { receipts } = await liveOf(rig.app);

    expect(within(receipts[to.first])).toBe(true);
  });

  // What makes an id unusable is held case by case in hookReceipt.test.ts and statusLineRoute.test.ts.
  const unusable: (PostedRoute & { fault: string; sessionId: unknown })[] = [
    { ...STATUS_LINE, fault: 'a null session id', sessionId: null },
    { ...STATUS_LINE, fault: 'a space in its session id', sessionId: 'sess 1' },
    { ...HOOK_ON, fault: 'a null session id', sessionId: null },
    { ...HOOK_ON, fault: 'a space in its session id', sessionId: 'sess 1' },
  ];

  it.each(unusable)('records no first time for a post to $route with $fault', async ({ sessionId, ...to }) => {
    const rig = await liveRig(to.hookRoute);
    await post(rig, to, sessionId);

    const { receipts } = await liveOf(rig.app);

    expect(receipts[to.first]).toBeNull();
  });

  it('forgets the first times after a restart', async () => {
    const rig = await liveRig(true);
    await post(rig, HOOK_ON);
    await post(rig, STATUS_LINE);
    stopRig(rig);
    const restarted = await startRig(rig);

    const { receipts } = await liveOf(restarted.app);

    expect({ hook: receipts.firstHookAt, statusLine: receipts.firstStatusLineAt }).toEqual({ hook: null, statusLine: null });
  });

  it.each(ROUTES)('pushes the first time of $route to an open tab', async (to) => {
    const rig = await liveRig(to.hookRoute);
    const events = await openEvents(rig.app);
    const pushed = events.next((e) => e.event === 'live' && (JSON.parse(e.data) as LiveSnapshot).receipts[to.receipt] !== null);

    const within = await post(rig, to);
    const event = await deadline(2_000, pushed, 'the live event after a first post');

    expect(within((JSON.parse(event.data) as LiveSnapshot).receipts[to.first])).toBe(true);
  });
});

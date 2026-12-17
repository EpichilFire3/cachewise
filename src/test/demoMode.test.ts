import type { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UsageLine } from '../core/planUsage';
import { fixtureDirs, SEC } from './jsonl';
import { closeRigs, liveOf, sendJson, startRig } from './liveFixtures';
import { closeDemos, demoApp, tickerSessionId } from './demoRig';
import { putStandIn } from './planUsageStandIn';
import { MIN } from './replayFixtures';

// Ticket #53, spec Behaviour 25 and 26 on the real app built on prepareDemo's folders with Config.demo set, as
// `cachewise --demo` runs it. The clock is frozen (Date only) at the real instant the test starts, because the
// live view takes a session's activity from its file's modification time, which the real clock writes (ledger
// Ruling 4); startup is that instant. `claude` is the stand-in of planUsageStandIn.ts, first on PATH.

let start = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  start = Date.now();
});

afterEach(async () => {
  await closeDemos();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await closeRigs();
});

const PRESS = '/api/live/plan-usage';

async function press(app: Hono): Promise<{ status: number; body: { ok: boolean; lines?: UsageLine[] } }> {
  const response = await app.request(PRESS, { method: 'POST' });
  return { status: response.status, body: (await response.json()) as { ok: boolean; lines?: UsageLine[] } };
}

/** Ledger Ruling 1: a warm card is working or waiting, inside its cache window. */
const WARM = expect.arrayContaining([expect.stringMatching(/^(working|waiting)$/)]) as unknown;

describe('demo mode flags', () => {
  it('marks the live view as demo data', async () => {
    const { app } = await demoApp(start);

    const body = await liveOf(app);

    expect(body.demo).toBe(true);
  });

  it('leaves the demo flag off on real logs', async () => {
    const rig = await startRig(await fixtureDirs({}));

    const body = await liveOf(rig.app);

    expect(body.demo === true).toBe(false);
  });

  it('serves the hook route, notify and rewrite alert switches off', async () => {
    const { app } = await demoApp(start);

    const { settings } = await liveOf(app);

    expect({ hookRoute: settings.hookRoute, notifyOn: settings.notifyOn, rewriteAlerts: settings.rewriteAlerts }).toEqual({
      hookRoute: false,
      notifyOn: false,
      rewriteAlerts: false,
    });
  });
});

describe('demo settings', () => {
  const fields: { field: 'hookRoute' | 'notifyOn' | 'rewriteAlerts' }[] = [{ field: 'hookRoute' }, { field: 'notifyOn' }, { field: 'rewriteAlerts' }];

  it.each(fields)('keeps $field off after a change asks for it on', async ({ field }) => {
    const { app } = await demoApp(start);
    await sendJson(app, 'PUT', '/api/live/settings', JSON.stringify({ [field]: true }));

    const { settings } = await liveOf(app);

    expect(settings[field]).toBe(false);
  });
});

describe('demo hook post', () => {
  // Ledger Ruling 13: handled as with the hook route off, which answers every hook post 200 ok (hookRoute.test.ts).
  it('answers 200 ok to a hook post for a ticker session', async () => {
    const { app } = await demoApp(start);

    const response = await sendJson(app, 'POST', '/api/hook', JSON.stringify({ session_id: tickerSessionId(0), hook_event_name: 'Stop' }));

    expect({ status: response.status, body: (await response.json()) as unknown }).toEqual({ status: 200, body: { ok: true } });
  });
});

describe('demo plan usage', () => {
  // Ledger Ruling 14: the figures are made up; the spec gives none of their values.
  it('answers made-up figures', async () => {
    await putStandIn('answers');
    const { app } = await demoApp(start);

    const answer = await press(app);

    expect({ status: answer.status, ok: answer.body.ok, lines: answer.body.lines }).toEqual({
      status: 200,
      ok: true,
      lines: expect.arrayContaining([expect.objectContaining({ percent: expect.any(Number) as unknown })]) as unknown,
    });
  });

  it('starts no claude process', async () => {
    const claude = await putStandIn('answers');
    const { app } = await demoApp(start);

    await press(app);

    expect(await claude.starts()).toEqual([]);
  });
});

describe('demo live view', () => {
  it('shows at least one warm card at startup', async () => {
    const { app } = await demoApp(start);

    const body = await liveOf(app);

    expect(body.cards.map((card) => card.state)).toEqual(WARM);
  });

  // The latest ticker request is then 4 minutes less a second old, the oldest it gets before the next tick.
  it('shows at least one warm card just before the second tick', async () => {
    const { app } = await demoApp(start);
    vi.setSystemTime(start + 4 * MIN - SEC);

    const body = await liveOf(app);

    expect(body.cards.map((card) => card.state)).toEqual(WARM);
  });

  it("reads the startup ticker request as a session's newest request", async () => {
    const { app } = await demoApp(start);

    const body = await liveOf(app);

    expect(body.cards.map((card) => card.lastTs)).toContain(start);
  });
});

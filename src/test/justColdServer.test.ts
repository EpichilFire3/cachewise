import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOUR } from './jsonl';
import { closeRigs, LIVE_NOW, liveOf, sessionDirs, startRig, stopRig, waitingLines } from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec e6-live-card Failure 35 and 38 and Data flow step 2 (ticket #82): after a restart, GET /api/live answers with
// the just-cold sessions worked out from the logs alone, beside a list of live cards whose rule is unchanged. The
// clock is frozen at LIVE_NOW and runs on from there, as liveServer.test.ts runs it; the session's last request
// wrote 1-hour cache tokens and its file was last written then, so its window ended an hour after it.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

/** The live response of a server started a second time over a log folder whose one session's window ended `ago` before LIVE_NOW. */
async function afterRestart(ago: number) {
  const last = LIVE_NOW - HOUR - ago;
  const dirs = await sessionDirs(last, ...waitingLines(last));
  stopRig(await startRig(dirs));
  const rig = await startRig(dirs);
  return liveOf(rig.app);
}

describe('the live state after a restart', () => {
  it('holds a session whose window ended 29 minutes ago in the just-cold list', async () => {
    const body = await afterRestart(29 * MIN);

    expect({ cards: body.cards.map((c) => c.sessionId), justCold: body.justCold.map((c) => c.sessionId) }).toEqual({ cards: [], justCold: ['sess-1'] });
  });

  it('holds no session whose window ended 31 minutes ago', async () => {
    const body = await afterRestart(31 * MIN);

    expect({ cards: body.cards.map((c) => c.sessionId), justCold: body.justCold.map((c) => c.sessionId) }).toEqual({ cards: [], justCold: [] });
  });

  it("gives the just-cold card the session's last request and the end of its window", async () => {
    const body = await afterRestart(29 * MIN);

    const card = body.justCold[0];
    expect({ lastTs: card?.lastTs, expiresAt: card?.expiresAt, state: card?.state }).toEqual({
      lastTs: LIVE_NOW - HOUR - 29 * MIN,
      expiresAt: LIVE_NOW - 29 * MIN,
      state: 'cold',
    });
  });
});

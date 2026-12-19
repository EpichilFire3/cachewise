import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WeekResponse } from '../server/app';
import { assistant, fixtureDirs, getJson, HOUR, humanPrompt, loadDirs, loadFixture, oneSession, removeTempDirs, SEC, T0 } from './jsonl';
import { PRICED } from './rewriteTotalsFixtures';
import { customTitle } from './titles';

// Spec e3-landing-and-setup, technical constraint: GET /api/week answers { logDir, found, week } for the 7 days
// before the request. The priced model is the shipped one of rewriteTotalsFixtures.ts: a 100,000-token rewrite
// on a 1-hour write costs 0.39 extra. The clock is pinned.

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const NOW = T0 + 5 * HOUR;

function pinClock(): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
}

describe('GET /api/week', () => {
  it('answers the folder and the week before the request', async () => {
    const back = T0 + 2 * HOUR;
    const loaded = await loadFixture(
      oneSession(
        customTitle('Compaction study', 'sess-1'),
        humanPrompt(T0 - SEC),
        assistant({ id: 'msg_1', at: T0, model: PRICED, stop: 'end_turn', usage: { write1h: 100_000 } }),
        humanPrompt(back),
        assistant({ id: 'msg_2', at: back + SEC, model: PRICED, stop: 'end_turn', usage: { write1h: 100_000 } }),
      ),
    );
    pinClock();

    const body = await getJson<WeekResponse>(loaded.app, '/api/week');

    expect(body).toMatchObject({
      logDir: loaded.logDir,
      found: true,
      week: {
        from: NOW - 604_800_000,
        to: NOW,
        sessions: 1,
        returns: 1,
        cold: 1,
        tokens: 100_000,
        pricedTokens: 100_000,
        extra: { point: expect.closeTo(0.39, 6) },
        unpriced: 0,
        costliest: { sessionId: 'sess-1', title: 'Compaction study', startTs: T0, at: back, awayMs: 2 * HOUR, tokens: 100_000, extra: { point: expect.closeTo(0.39, 6) } },
      },
    });
  });

  it('answers found false and an empty week given no log folder', async () => {
    const dirs = await fixtureDirs({});
    const logDir = join(dirs.logDir, 'absent');
    const loaded = await loadDirs({ ...dirs, logDir });
    pinClock();

    const body = await getJson<WeekResponse>(loaded.app, '/api/week');

    expect(body).toMatchObject({ logDir, found: false, week: { sessions: 0, returns: 0, cold: 0, tokens: 0, costliest: null } });
  });
});

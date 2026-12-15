import { afterEach, describe, expect, it } from 'vitest';
import type { ReplayResponse, SessionDetailResponse, SessionsResponse } from '../server/app';
import { runCompaction, warmSession, warmSessionWithoutNumbers } from './compactionCallFixtures';
import { getJson, loadFixture, onlySessionDetail, removeTempDirs, type Files } from './jsonl';

// Ticket #38 criterion 9: the estimate is never added to a measured cost, a total or a replay. Measured
// figures are the logged tokens at the shipped sonnet prices (input 2 per million, 5-minute write x1.25,
// unverified): 100,000 x 2e-6 x 1.25 + 25,000 x 2e-6 x 1.25 = 0.3125, 0.25 to 0.390625; with the call's
// 0.31 added it would be 0.6225. The cause totals and the replay are also compared with the same log written
// without the numbers, as an older Claude Code wrote it (Ruling S10).

afterEach(removeTempDirs);

const MEASURED = { point: expect.closeTo(0.3125, 9), low: expect.closeTo(0.25, 9), high: expect.closeTo(0.390625, 9) };

async function sessionsOf(files: Files): Promise<SessionsResponse> {
  return getJson<SessionsResponse>((await loadFixture(files)).app, '/api/sessions');
}

async function replayOf(files: Files): Promise<ReplayResponse> {
  return getJson<ReplayResponse>((await loadFixture(files)).app, '/api/replay');
}

describe('measured figures', () => {
  it('leaves the estimate out of the session cost', async () => {
    const body = await onlySessionDetail(await loadFixture(warmSession()));

    expect(body.cost).toEqual(MEASURED);
  });

  it('leaves the estimate out of a subagent run cost', async () => {
    const body = (await onlySessionDetail(await loadFixture(runCompaction))) as SessionDetailResponse;

    expect(body.subagents.map((run) => run.cost)).toEqual([MEASURED]);
  });

  it("leaves the estimate out of the history's total cost", async () => {
    expect((await sessionsOf(warmSession())).totals.cost).toEqual(MEASURED);
  });

  it('leaves the totals per rewrite cause as they are for the same log without the numbers', async () => {
    const withNumbers = (await sessionsOf(warmSession())).totals.rewrites.causes;
    const without = (await sessionsOf(warmSessionWithoutNumbers())).totals.rewrites.causes;

    expect(withNumbers).toEqual(without);
  });

  it('leaves the estimate out of the actual replay total', async () => {
    const replay = (await replayOf(warmSession())).replay;

    expect(replay.policies.find((p) => p.id === 'actual')?.total).toEqual(MEASURED);
  });

  it('leaves every replay figure as it is for the same log without the numbers', async () => {
    const withNumbers = (await replayOf(warmSession())).replay;
    const without = (await replayOf(warmSessionWithoutNumbers())).replay;

    expect(withNumbers).toEqual(without);
  });
});

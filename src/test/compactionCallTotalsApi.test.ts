import { afterEach, describe, expect, it } from 'vitest';
import type { CompactionCallTotals } from '../core/compactionCalls';
import { NO_MONEY } from '../core/pricing';
import type { SessionsResponse } from '../server/app';
import { fourCalls } from './compactionCallFixtures';
import { getJson, loadFixture, removeTempDirs, type Files } from './jsonl';
import { noRewrites } from './rewriteTotalsFixtures';

// Ticket #38 criterion 8 through GET /api/sessions: totals.rewrites.compactionCalls over every session and
// subagent run. fourCalls's totals are hand-derived in compactionCallFixtures.ts.

afterEach(removeTempDirs);

async function callTotalsOf(files: Files): Promise<CompactionCallTotals> {
  const loaded = await loadFixture(files);
  return (await getJson<SessionsResponse>(loaded.app, '/api/sessions')).totals.rewrites.compactionCalls;
}

describe('compaction call totals', () => {
  it('totals the compaction calls of every session and subagent run', async () => {
    const totals = await callTotalsOf(fourCalls);

    expect({ count: totals.count, cold: totals.cold, auto: totals.auto, contextTokens: totals.contextTokens, unpriced: totals.unpriced }).toEqual({
      count: 4,
      cold: 2,
      auto: 3,
      contextTokens: 420_000,
      unpriced: 1,
    });
  });

  // 0.31 + 0.30 + 0.008 = 0.618; 0.8x 0.4944, 1.25x 0.7725; the unpriced call adds nothing.
  it('totals the estimated cost of the priced calls', async () => {
    const totals = await callTotalsOf(fourCalls);

    expect(totals.cost).toEqual({ point: expect.closeTo(0.618, 9), low: expect.closeTo(0.4944, 9), high: expect.closeTo(0.7725, 9) });
  });

  it('gives a history with no compaction zero compaction call totals', async () => {
    expect(await callTotalsOf(noRewrites)).toEqual({
      count: 0,
      cold: 0,
      auto: 0,
      contextTokens: 0,
      tokens: 0,
      pricedTokens: 0,
      cost: NO_MONEY,
      unpriced: 0,
    });
  });
});

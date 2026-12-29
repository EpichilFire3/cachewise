import { afterEach, describe, expect, it } from 'vitest';
import type { RewriteCause } from '../core/rewrites';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { fourCalls } from './compactionCallFixtures';
import { detailPath, getJson, loadFixture, onlyId, removeTempDirs, type Files } from './jsonl';
import { mixedSession, sessionWithMixedRun, twoSessions } from './pricedMixFixtures';
import { threeUnpriced } from './rewriteTotalsFixtures';

// Spec e2-tokens-first Behaviour 5 and Data flow 2 and 3: the API serves the count of the priced tokens beside
// the count of all tokens wherever dollars are summed, by kind for a session and a run. Counts are hand-summed
// from pricedMixFixtures.ts, rewriteTotalsFixtures.ts and compactionCallFixtures.ts.

afterEach(removeTempDirs);

async function sessionsOf(files: Files): Promise<SessionsResponse> {
  return getJson<SessionsResponse>((await loadFixture(files)).app, '/api/sessions');
}

/** MAIN of pricedMixFixtures.ts: the priced request's tokens by kind. */
const MAIN_TOKENS = { input: 4_812, read: 60_000, write5m: 0, write1h: 10_000, writeUnsplit: 0, output: 6_000 };

describe('priced tokens beside all tokens', () => {
  it('counts the priced tokens of a session by kind beside all its tokens', async () => {
    const inputs = (await sessionsOf(mixedSession)).sessions[0]?.inputs;

    expect({ priced: inputs?.pricedTokens, all: inputs?.tokens }).toEqual({
      priced: MAIN_TOKENS,
      all: { input: 5_812, read: 75_000, write5m: 2_000, write1h: 10_000, writeUnsplit: 0, output: 7_188 },
    });
  });

  it('counts the priced tokens of a subagent run by kind beside all its tokens', async () => {
    const loaded = await loadFixture(sessionWithMixedRun);

    const detail = await getJson<SessionDetailResponse>(loaded.app, detailPath(onlyId(loaded)));

    const inputs = detail.subagents[0]?.inputs;
    expect({ priced: inputs?.pricedTokens, all: inputs?.tokens }).toEqual({
      priced: { input: 1_200, read: 0, write5m: 0, write1h: 0, writeUnsplit: 0, output: 1_200 },
      all: { input: 1_700, read: 0, write5m: 0, write1h: 0, writeUnsplit: 0, output: 1_300 },
    });
  });

  it('rolls the priced tokens of a subagent run into its session', async () => {
    const inputs = (await sessionsOf(sessionWithMixedRun)).sessions[0]?.inputs;

    expect({ priced: inputs?.pricedTokens, all: inputs?.tokens }).toEqual({
      priced: { ...MAIN_TOKENS, input: 6_012, output: 7_200 },
      all: { ...MAIN_TOKENS, input: 6_512, output: 7_300 },
    });
  });

  it('sums the priced tokens of all sessions beside all their tokens', async () => {
    const { inputs } = (await sessionsOf(twoSessions)).totals;

    expect({ priced: inputs.pricedTokens, all: inputs.tokens }).toEqual({
      priced: { ...MAIN_TOKENS, input: 14_000, output: 16_000 },
      all: { input: 15_000, read: 75_000, write5m: 2_000, write1h: 10_000, writeUnsplit: 0, output: 17_188 },
    });
  });

  const causes: { cause: RewriteCause; pricedTokens: number; tokens: number }[] = [
    { cause: 'unknown', pricedTokens: 100_000, tokens: 179_000 },
    { cause: 'compaction', pricedTokens: 0, tokens: 30_000 },
  ];

  it.each(causes)('counts the priced tokens of the $cause rewrites beside all of them', async ({ cause, pricedTokens, tokens }) => {
    const row = (await sessionsOf(threeUnpriced)).totals.rewrites.causes.find((c) => c.cause === cause);

    expect({ pricedTokens: row?.pricedTokens, tokens: row?.tokens }).toEqual({ pricedTokens, tokens });
  });

  // Context and summary: 170,000 + 110,000 + 130,000 priced, and 55,000 with no price.
  it('counts the context and summary of the priced compaction calls beside those of all calls', async () => {
    const calls = (await sessionsOf(fourCalls)).totals.rewrites.compactionCalls;

    expect({ pricedTokens: calls.pricedTokens, tokens: calls.tokens }).toEqual({ pricedTokens: 410_000, tokens: 465_000 });
  });
});

import { NO_MONEY } from '../core/pricing';
import type { RewriteTotals } from '../core/rewrites';
import { assistant, compaction, HOUR, jsonl, SEC, T0, type Files, type Usage } from './jsonl';
import { MIN } from './replayFixtures';
import { recordedLines } from './requestRecords';
import { runPaths } from './titles';

// Transcript trees for the rewrite totals (spec m4 Behaviour 15 to 17, Failure 19 and 20). Each rewrite
// uses a shape rewritesApi.test.ts proves on the session page, so the totals are the hand sums below.
// requestLine and SWITCHED_MODEL are the one definition; rewritesApi.test.ts imports them.

/** The model a model switch moves to; it has no price-file entry. */
export const SWITCHED_MODEL = 'synthetic-model-b';

/** Priced by the shipped price file: a 100,000-token rewrite on a 1-hour write costs 0.39 (rewritesApi.test.ts). */
export const PRICED = 'claude-sonnet-5-5';

export const DAY = 24 * HOUR;

/** A request's assistant entry; without a model, the jsonl.ts default, which has no price-file entry. */
export const requestLine = (id: string, at: number, usage: Usage, model?: string): string =>
  model === undefined ? assistant({ id, at, usage }) : assistant({ id, at, usage, model });

/**
 * The rewrite totals of a session list with no rewrite: one zero row per cause, nothing unpriced, no period,
 * and no compaction call (every figure zero, nothing unpriced).
 */
export const NO_REWRITES: RewriteTotals = {
  causes: [
    { cause: 'compaction', count: 0, tokens: 0, pricedTokens: 0, extra: NO_MONEY },
    { cause: 'expiry', count: 0, tokens: 0, pricedTokens: 0, extra: NO_MONEY },
    { cause: 'model switch', count: 0, tokens: 0, pricedTokens: 0, extra: NO_MONEY },
    { cause: 'early prefix change', count: 0, tokens: 0, pricedTokens: 0, extra: NO_MONEY },
    { cause: 'unknown', count: 0, tokens: 0, pricedTokens: 0, extra: NO_MONEY },
  ],
  unpriced: 0,
  compactionCalls: { count: 0, cold: 0, auto: 0, contextTokens: 0, tokens: 0, pricedTokens: 0, cost: NO_MONEY, unpriced: 0 },
  period: null,
};

const pathsA = runPaths('proj-a', 'sess-ta', 'agent-ta');

/**
 * Unpriced: unknown 79,000 at T0 + 1 min; compaction 30,000 at T0 + 2 min; expiry 30,000 at T0 + 8 min
 * (6 minutes after a 5-minute write).
 */
const sessionA = jsonl(
  requestLine('msg_a0', T0, { write5m: 100_000 }),
  requestLine('msg_a1', T0 + MIN, { read: 21_000, write5m: 79_000 }),
  compaction(T0 + 90 * SEC),
  requestLine('msg_a2', T0 + 2 * MIN, { write5m: 30_000 }),
  requestLine('msg_a3', T0 + 8 * MIN, { write5m: 30_000 }),
);

/** Unpriced: a first write of 50,000, then model switch 50,000 a minute later. */
const runA = jsonl(requestLine('msg_r0', T0 + 3 * MIN, { write5m: 50_000 }), requestLine('msg_r1', T0 + 4 * MIN, { write5m: 50_000 }, SWITCHED_MODEL));

/** Priced: unknown 100,000 on a 1-hour write, extra cost 0.39. */
const sessionB = jsonl(requestLine('msg_b0', T0 + HOUR, { write1h: 100_000 }, PRICED), requestLine('msg_b1', T0 + HOUR + MIN, { write1h: 100_000 }, PRICED));

/** Unpriced, with request records: early prefix change 100,000 (a tools change). */
const sessionC = jsonl(
  ...recordedLines(
    [
      { id: 'msg_c1', at: T0 + 2 * HOUR + 5 * SEC, startAt: T0 + 2 * HOUR, usage: { write5m: 100_000 } },
      { id: 'msg_c2', at: T0 + 2 * HOUR + 65 * SEC, startAt: T0 + 2 * HOUR + 60 * SEC, usage: { write5m: 100_000 }, shape: 'more tools' },
    ],
    'sess-tc',
  ),
);

/**
 * Every cause once, unknown twice. Totals: compaction 1 / 30,000; expiry 1 / 30,000; model switch 1 / 50,000;
 * early prefix change 1 / 100,000; unknown 2 / 179,000. Unpriced rewrites: 5.
 */
export const fiveCauses: Files = {
  [pathsA.session]: sessionA,
  [pathsA.run]: runA,
  'proj-b/sess-tb.jsonl': sessionB,
  'proj-b/sess-tc.jsonl': sessionC,
};

/**
 * Three unpriced rewrites, one each of unknown, compaction and expiry, and one priced unknown. Totals:
 * compaction 1 / 30,000; expiry 1 / 30,000; unknown 2 / 179,000 with extra 0.39; unpriced 3. The
 * requests with no price number 4.
 */
export const threeUnpriced: Files = {
  [pathsA.session]: sessionA,
  'proj-b/sess-tb.jsonl': sessionB,
};

/** One unpriced rewrite: unknown 79,000 a minute after the first request. */
export const oneRewrite: Files = {
  'proj-a/sess-one.jsonl': jsonl(requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + MIN, { read: 21_000, write5m: 79_000 })),
};

/** A first write and a warm read of all of it: no rewrite. */
export const noRewrites: Files = {
  'proj-a/sess-none.jsonl': jsonl(requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + MIN, { read: 100_000 })),
};

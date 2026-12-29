import { HOUR, jsonl, oneSession, T0, type Files, type Usage } from './jsonl';
import { MIN } from './replayFixtures';
import { PRICED, requestLine } from './rewriteTotalsFixtures';
import { runPaths } from './titles';

// Transcripts that mix requests with and without a price. PRICED is claude-sonnet-5-5 in the shipped price
// file: input 2, output 10, 1-hour write 4, read 0.1 per million, unverified, so a cost is the range 0.8x to
// 1.25x of its point. A request with no model given has no price. No request here is a rewrite, but for
// pricedRewrite.

/**
 * 80,812 tokens: 4,812 x 2e-6 + 60,000 x 0.1e-6 + 10,000 x 4e-6 + 6,000 x 10e-6 = 0.115624 on PRICED,
 * 0.0924992 to 0.14453.
 */
const MAIN: Usage = { input: 4_812, read: 60_000, write1h: 10_000, output: 6_000 };

/** 19,188 tokens. */
const REST: Usage = { input: 1_000, read: 15_000, write5m: 2_000, output: 1_188 };

/** 80,812 priced tokens and 19,188 with no price: 100,000 in all. */
const mixedLines = jsonl(requestLine('msg_m0', T0, REST), requestLine('msg_m1', T0 + MIN, MAIN, PRICED));

export const mixedSession: Files = { 'proj-a/sess-mixed.jsonl': mixedLines };

/**
 * The mixed session and one of 19,188 tokens, all priced: 9,188 x 2e-6 + 10,000 x 10e-6 = 0.118376, 0.0947008
 * to 0.14797. Together 100,000 priced tokens of 119,188, 0.1872 to 0.2925.
 */
export const twoSessions: Files = {
  ...mixedSession,
  'proj-b/sess-priced.jsonl': jsonl(requestLine('msg_p0', T0 + HOUR, { input: 9_188, output: 10_000 }, PRICED)),
};

/** One request of 80,812 tokens whose model has no price. */
export const unpricedSession: Files = oneSession(requestLine('msg_u0', T0, MAIN));

/** One request of 80,812 tokens, priced. */
export const pricedSession: Files = oneSession(requestLine('msg_o0', T0, MAIN, PRICED));

const paths = runPaths('proj-a', 'sess-parent', 'agent-p1');

/**
 * The session's own request of 80,812 tokens and a run of 2,400: 1,200 x 2e-6 + 1,200 x 10e-6 = 0.0144, 0.01152
 * to 0.018. Together 83,212 tokens, 0.130024, 0.1040192 to 0.16253.
 */
export const sessionWithRun: Files = {
  [paths.session]: jsonl(requestLine('msg_s0', T0, MAIN, PRICED)),
  [paths.run]: jsonl(requestLine('msg_r0', T0 + MIN, { input: 1_200, output: 1_200 }, PRICED)),
};

/** The same with a second request in the run, of 600 tokens with no price. */
export const sessionWithMixedRun: Files = {
  [paths.session]: jsonl(requestLine('msg_s0', T0, MAIN, PRICED)),
  [paths.run]: jsonl(requestLine('msg_r0', T0 + MIN, { input: 1_200, output: 1_200 }, PRICED), requestLine('msg_r1', T0 + 2 * MIN, { input: 500, output: 100 })),
};

/** A 1-hour write of 100,000 tokens made twice: the second rewrites them for 100,000 x (4 - 0.1)e-6 = 0.39 extra, 0.312 to 0.4875. */
export const pricedRewrite: Files = oneSession(requestLine('msg_w0', T0, { write1h: 100_000 }, PRICED), requestLine('msg_w1', T0 + MIN, { write1h: 100_000 }, PRICED));

import { compaction, HOUR, iso, jsonl, oneSession, PRIVATE, SEC, T0, type Files } from './jsonl';
import { MIN } from './replayFixtures';
import { PRICED, requestLine } from './rewriteTotalsFixtures';
import { runPaths } from './titles';

// Transcripts for the compaction call estimates (ticket #38, no spec; the ticket body is the authority).
// A compaction line carries the numbers under compactMetadata as Claude Code writes it (bundle, Externals):
// preTokens is the summarised context, postTokens the summary (ledger Ruling S1). Every compaction line
// also carries transcript text marked PRIVATE, which must never come back out. Prices are the shipped ones
// (bundle): claude-sonnet-5-5 input 2, output 10, read 0.1 per million; claude-haiku-5-5 input 0.1, output
// 0.5, read 0.01 per million; all unverified, so a cost is the range 0.8x to 1.25x of its point.

export type Trigger = 'manual' | 'auto';

/** Priced by the shipped price file at a twentieth of sonnet's input price. */
export const HAIKU = 'claude-haiku-5-5';

export interface CompactionNumbersSpec {
  trigger: Trigger;
  contextTokens: number;
  summaryTokens: number;
  durationMs: number;
}

/** A compaction line with its numbers, as current Claude Code versions write it. */
export function compactionWith(at: number, numbers: CompactionNumbersSpec): string {
  return JSON.stringify({
    type: 'system',
    subtype: 'compact_boundary',
    level: 'info',
    timestamp: iso(at),
    content: `conversation compacted ${PRIVATE}`,
    compactMetadata: { trigger: numbers.trigger, preTokens: numbers.contextTokens, postTokens: numbers.summaryTokens, durationMs: numbers.durationMs },
  });
}

/** The context and summary of the warm and cold fixtures, with a 30-second duration. */
export const standardNumbers = (trigger: Trigger): CompactionNumbersSpec => ({ trigger, contextTokens: 150_000, summaryTokens: 20_000, durationMs: 30 * SEC });

/**
 * Warm: a request at T0 writes 100,000 on the 5-minute window; the compaction at T0 + 2 min took 30 s, so
 * its call started at T0 + 1.5 min; a request at T0 + 3 min writes 25,000. On sonnet the call costs
 * 100,000 x 0.1e-6 + 50,000 x 2e-6 + 20,000 x 10e-6 = 0.31 (0.248 to 0.3875); the measured cost is
 * 0.25 + 0.0625 = 0.3125 (0.25 to 0.390625).
 */
export function warmLines(trigger: Trigger = 'manual', before: string = PRICED, after: string = PRICED): string[] {
  return [
    requestLine('msg_1', T0, { write5m: 100_000 }, before),
    compactionWith(T0 + 2 * MIN, standardNumbers(trigger)),
    requestLine('msg_2', T0 + 3 * MIN, { write5m: 25_000 }, after),
  ];
}

export function warmSession(trigger: Trigger = 'manual', before: string = PRICED, after: string = PRICED): Files {
  return oneSession(...warmLines(trigger, before, after));
}

/** The warm fixture as an older Claude Code wrote it: the compaction line without its numbers. */
export function warmSessionWithoutNumbers(): Files {
  return oneSession(requestLine('msg_1', T0, { write5m: 100_000 }, PRICED), compaction(T0 + 2 * MIN), requestLine('msg_2', T0 + 3 * MIN, { write5m: 25_000 }, PRICED));
}

/**
 * Cold: the warm fixture with the compaction at T0 + 7 min (call start T0 + 6.5 min, past the 5-minute
 * window). On sonnet the call costs 150,000 x 2e-6 + 20,000 x 10e-6 = 0.50 (0.40 to 0.625).
 */
export function coldLines(trigger: Trigger = 'manual'): string[] {
  return [
    requestLine('msg_1', T0, { write5m: 100_000 }, PRICED),
    compactionWith(T0 + 7 * MIN, standardNumbers(trigger)),
    requestLine('msg_2', T0 + 8 * MIN, { write5m: 25_000 }, PRICED),
  ];
}

export function coldSession(trigger: Trigger = 'manual'): Files {
  return oneSession(...coldLines(trigger));
}

/**
 * The last request writes 100,000 on the given window at T0; the compaction comes `afterMs` later with the
 * given duration; a request a minute after the compaction writes 25,000. The model has no price.
 */
export function windowCase(window: '5m' | '1h', afterMs: number, durationMs: number): Files {
  return oneSession(
    requestLine('msg_1', T0, window === '5m' ? { write5m: 100_000 } : { write1h: 100_000 }),
    compactionWith(T0 + afterMs, { trigger: 'manual', contextTokens: 150_000, summaryTokens: 20_000, durationMs }),
    requestLine('msg_2', T0 + afterMs + MIN, { write5m: 25_000 }),
  );
}

const runA = runPaths('proj-a', 'sess-run', 'agent-r1');

/**
 * A session whose only request has no price, and a subagent run holding the warm shape on sonnet a minute
 * later: request at T0 + 1 min writes 100,000, compaction at T0 + 3 min (call start T0 + 2.5 min), request at
 * T0 + 4 min writes 25,000. The run's call costs 0.31; the run's measured cost is 0.3125.
 */
export const runCompaction: Files = {
  [runA.session]: jsonl(requestLine('msg_s0', T0, { input: 10 })),
  [runA.run]: jsonl(
    requestLine('msg_r0', T0 + MIN, { write5m: 100_000 }, PRICED),
    compactionWith(T0 + 3 * MIN, standardNumbers('manual')),
    requestLine('msg_r1', T0 + 4 * MIN, { write5m: 25_000 }, PRICED),
  ),
};

const runX = runPaths('proj-a', 'sess-cx', 'agent-c1');

/**
 * Four calls. Session X: A, manual, warm on sonnet (150,000 / 20,000, 100,000 cached): 0.31; B at T0 + 20 min,
 * auto, cold on sonnet (100,000 / 10,000, last request at T0 + 3 min on the 5-minute window): 0.30. Its
 * subagent run: C at T0 + 40 min, auto, cold (last request at T0 + 30 min), no price (50,000 / 5,000).
 * Session Y: D at T0 + 1 h 2 min, auto, warm on haiku (120,000 / 10,000, 100,000 cached):
 * 0.001 + 0.002 + 0.005 = 0.008. Totals: 4 calls, 2 cold, 3 started by Claude Code, 420,000 summarised,
 * 1 with no price, cost 0.618 (0.4944 to 0.7725).
 */
export const fourCalls: Files = {
  [runX.session]: jsonl(
    requestLine('msg_x0', T0, { write5m: 100_000 }, PRICED),
    compactionWith(T0 + 2 * MIN, standardNumbers('manual')),
    requestLine('msg_x1', T0 + 3 * MIN, { write5m: 20_000 }, PRICED),
    compactionWith(T0 + 20 * MIN, { trigger: 'auto', contextTokens: 100_000, summaryTokens: 10_000, durationMs: 30 * SEC }),
    requestLine('msg_x2', T0 + 21 * MIN, { write5m: 10_000 }, PRICED),
  ),
  [runX.run]: jsonl(
    requestLine('msg_c0', T0 + 30 * MIN, { write5m: 50_000 }),
    compactionWith(T0 + 40 * MIN, { trigger: 'auto', contextTokens: 50_000, summaryTokens: 5_000, durationMs: 30 * SEC }),
    requestLine('msg_c1', T0 + 41 * MIN, { write5m: 5_000 }),
  ),
  'proj-b/sess-cy.jsonl': jsonl(
    requestLine('msg_y0', T0 + HOUR, { write5m: 100_000 }, HAIKU),
    compactionWith(T0 + HOUR + 2 * MIN, { trigger: 'auto', contextTokens: 120_000, summaryTokens: 10_000, durationMs: 30 * SEC }),
    requestLine('msg_y1', T0 + HOUR + 3 * MIN, { write5m: 10_000 }, HAIKU),
  ),
};

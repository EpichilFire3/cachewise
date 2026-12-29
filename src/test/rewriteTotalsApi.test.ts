import { afterEach, describe, expect, it } from 'vitest';
import { NO_MONEY } from '../core/pricing';
import type { RewriteCause, RewriteTotals } from '../core/rewrites';
import type { SessionsResponse } from '../server/app';
import { getJson, HOUR, humanPrompt, jsonl, loadFixture, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { MIN } from './replayFixtures';
import { DAY, fiveCauses, oneRewrite, requestLine, SWITCHED_MODEL, threeUnpriced } from './rewriteTotalsFixtures';
import { runPaths } from './titles';

// Spec m4 Behaviour 15 and 16, Failure 20 (totals), through GET /api/sessions: totals.rewrites carries
// one row per rewrite cause (count, rewritten tokens, extra cost), the rewrites with no price, and the
// period of the loaded logs. Rows are compared as sorted copies (ledger Ruling T5); extra cost on its
// point at 1e-9 (Ruling T8).

afterEach(removeTempDirs);

type CauseTotal = RewriteTotals['causes'][number];

async function totalsOf(files: Files): Promise<RewriteTotals> {
  const loaded = await loadFixture(files);
  return (await getJson<SessionsResponse>(loaded.app, '/api/sessions')).totals.rewrites;
}

const byCause = (x: { cause: string }, y: { cause: string }): number => (x.cause < y.cause ? -1 : x.cause > y.cause ? 1 : 0);

function rowOf(totals: RewriteTotals, cause: RewriteCause): CauseTotal {
  const found = totals.causes.find((c) => c.cause === cause);
  if (found === undefined) throw new Error(`the totals have no ${cause} row`);
  return found;
}

describe('rewrite totals per cause', () => {
  it('totals the rewrites of every session and subagent run per cause', async () => {
    const totals = await totalsOf(fiveCauses);

    expect(totals.causes.map((c) => ({ cause: c.cause, count: c.count, tokens: c.tokens })).sort(byCause)).toEqual([
      { cause: 'compaction', count: 1, tokens: 30_000 },
      { cause: 'early prefix change', count: 1, tokens: 100_000 },
      { cause: 'expiry', count: 1, tokens: 30_000 },
      { cause: 'model switch', count: 1, tokens: 50_000 },
      { cause: 'unknown', count: 2, tokens: 179_000 },
    ]);
  });

  it('counts a rewrite in a subagent run in its cause', async () => {
    const paths = runPaths('proj-a', 'sess-run', 'agent-r1');
    const totals = await totalsOf({
      [paths.session]: jsonl(requestLine('msg_s0', T0, { write5m: 100_000 })),
      [paths.run]: jsonl(requestLine('msg_r0', T0 + MIN, { write5m: 50_000 }), requestLine('msg_r1', T0 + 2 * MIN, { write5m: 50_000 }, SWITCHED_MODEL)),
    });

    const row = rowOf(totals, 'model switch');
    expect({ count: row.count, tokens: row.tokens }).toEqual({ count: 1, tokens: 50_000 });
  });

  it('gives each cause with no rewrite a row of zero count, tokens and extra cost', async () => {
    const totals = await totalsOf(oneRewrite);

    expect(totals.causes.filter((c) => c.cause !== 'unknown').sort(byCause)).toEqual([
      { cause: 'compaction', count: 0, tokens: 0, pricedTokens: 0, extra: NO_MONEY },
      { cause: 'early prefix change', count: 0, tokens: 0, pricedTokens: 0, extra: NO_MONEY },
      { cause: 'expiry', count: 0, tokens: 0, pricedTokens: 0, extra: NO_MONEY },
      { cause: 'model switch', count: 0, tokens: 0, pricedTokens: 0, extra: NO_MONEY },
    ]);
  });

  it('counts no first write of a session or a subagent run', async () => {
    const paths = runPaths('proj-a', 'sess-first', 'agent-f1');
    const totals = await totalsOf({
      [paths.session]: jsonl(requestLine('msg_s0', T0, { write5m: 100_000 }), requestLine('msg_s1', T0 + MIN, { read: 100_000 })),
      [paths.run]: jsonl(requestLine('msg_r0', T0 + 2 * MIN, { write5m: 100_000 })),
    });

    expect(totals.causes.map((c) => ({ cause: c.cause, count: c.count, tokens: c.tokens })).sort(byCause)).toEqual([
      { cause: 'compaction', count: 0, tokens: 0 },
      { cause: 'early prefix change', count: 0, tokens: 0 },
      { cause: 'expiry', count: 0, tokens: 0 },
      { cause: 'model switch', count: 0, tokens: 0 },
      { cause: 'unknown', count: 0, tokens: 0 },
    ]);
  });

  it('counts a request whose entry repeats three times once', async () => {
    const repeat = requestLine('msg_2', T0 + 60 * SEC, { read: 23_000, write5m: 82_000 });
    const totals = await totalsOf({
      'proj-a/sess-rep.jsonl': jsonl(
        requestLine('msg_0', T0, { write5m: 100_000 }),
        requestLine('msg_1', T0 + 30 * SEC, { read: 100_000, write5m: 2_000 }),
        repeat,
        repeat,
        repeat,
      ),
    });

    const row = rowOf(totals, 'unknown');
    expect({ count: row.count, tokens: row.tokens }).toEqual({ count: 1, tokens: 79_000 });
  });
});

describe('rewrites with no price', () => {
  it("counts a rewrite with no price in its row's number and tokens", async () => {
    const row = rowOf(await totalsOf(threeUnpriced), 'unknown');

    expect({ count: row.count, tokens: row.tokens }).toEqual({ count: 2, tokens: 179_000 });
  });

  it('adds nothing to the extra cost for a rewrite with no price', async () => {
    const row = rowOf(await totalsOf(threeUnpriced), 'unknown');

    expect(row.extra.point).toBeCloseTo(0.39, 9);
  });

  it('counts how many rewrites had no price', async () => {
    const totals = await totalsOf(threeUnpriced);

    expect(totals.unpriced).toBe(3);
  });
});

describe('period', () => {
  // Behaviour 16. Logs without request records, so each request's only time is its reply (Ruling T4).
  it('runs from the earliest to the latest request of the sessions and subagent runs', async () => {
    const paths = runPaths('proj-a', 'sess-pa', 'agent-p1');
    const totals = await totalsOf({
      [paths.session]: jsonl(requestLine('msg_s0', T0, { input: 10 }), requestLine('msg_s1', T0 + MIN, { input: 10 })),
      [paths.run]: jsonl(requestLine('msg_r0', T0 + 3 * DAY + HOUR, { input: 10 })),
      'proj-b/sess-pb.jsonl': jsonl(requestLine('msg_b0', T0 + 3 * DAY, { input: 10 })),
    });

    expect(totals.period).toEqual({ from: T0, to: T0 + 3 * DAY + HOUR });
  });

  it('leaves human prompts before and after the requests out of the period', async () => {
    const totals = await totalsOf({
      'proj-a/sess-pp.jsonl': jsonl(
        humanPrompt(T0 - HOUR),
        requestLine('msg_1', T0, { input: 10 }),
        requestLine('msg_2', T0 + MIN, { input: 10 }),
        humanPrompt(T0 + DAY),
      ),
    });

    expect(totals.period).toEqual({ from: T0, to: T0 + MIN });
  });

  it('starts and ends the period at the only request', async () => {
    const totals = await totalsOf({ 'proj-a/sess-p1.jsonl': jsonl(requestLine('msg_1', T0, { input: 10 })) });

    expect(totals.period).toEqual({ from: T0, to: T0 });
  });

  it('gives logs with no request no period', async () => {
    const totals = await totalsOf({ 'proj-a/sess-p0.jsonl': jsonl(humanPrompt(T0), humanPrompt(T0 + 10 * SEC)) });

    expect(totals.period).toBeNull();
  });
});

import { afterEach, describe, expect, it } from 'vitest';
import type { CompactionCall, CompactionCallEntry } from '../core/compactionCalls';
import type { CompactionNumbers } from '../core/transcript';
import type { SessionDetailResponse } from '../server/app';
import { compactionWith, coldSession, fourCalls, HAIKU, runCompaction, standardNumbers, warmSession, windowCase } from './compactionCallFixtures';
import { compaction, detailPath, getJson, loadFixture, MODEL, oneSession, onlySessionDetail, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { MIN } from './replayFixtures';
import { recordedLines } from './requestRecords';
import { PRICED, requestLine } from './rewriteTotalsFixtures';

// Ticket #38 criteria 1 to 4, 6 and 7 through GET /api/sessions/:id: the session's compactionCalls and each
// subagent run's hold one entry per compaction whose numbers the log records. Costs are hand-derived in
// compactionCallFixtures.ts and compared on their point at 1e-9.

afterEach(removeTempDirs);

async function detailOf(files: Files): Promise<SessionDetailResponse> {
  return (await onlySessionDetail(await loadFixture(files))) as SessionDetailResponse;
}

async function entriesOf(files: Files): Promise<CompactionCallEntry[]> {
  return (await detailOf(files)).compactionCalls;
}

async function onlyCall(files: Files): Promise<CompactionCall> {
  const entries = await entriesOf(files);
  const found = entries[0];
  if (entries.length !== 1 || found === undefined) throw new Error(`expected one compaction call, found ${entries.length}`);
  return found.call;
}

describe('warm compaction call', () => {
  it('marks a call that started inside the window of the last request before it warm', async () => {
    expect((await onlyCall(warmSession())).isWarm).toBe(true);
  });

  it('gives a warm call the summarised context, the summary and what the last request had cached', async () => {
    const call = await onlyCall(warmSession());

    expect({ contextTokens: call.contextTokens, summaryTokens: call.summaryTokens, cachedTokens: call.cachedTokens }).toEqual({
      contextTokens: 150_000,
      summaryTokens: 20_000,
      cachedTokens: 100_000,
    });
  });

  // 100,000 x 0.1e-6 + 50,000 x 2e-6 + 20,000 x 10e-6 = 0.31.
  it('prices a warm call at the cache read price for the cached part, the input price for the rest and the output price for the summary', async () => {
    expect((await onlyCall(warmSession())).cost?.point).toBeCloseTo(0.31, 9);
  });

  // Haiku before, sonnet after: 100,000 x 0.01e-6 + 50,000 x 0.1e-6 + 20,000 x 0.5e-6 = 0.016.
  it('takes the model and price of the last request before the compaction', async () => {
    const call = await onlyCall(warmSession('manual', HAIKU, PRICED));

    expect({ model: call.model, point: call.cost?.point }).toEqual({ model: HAIKU, point: expect.closeTo(0.016, 9) });
  });
});

describe('who started the compaction', () => {
  const rows: { trigger: CompactionNumbers['trigger'] }[] =[{ trigger: 'manual' }, { trigger: 'auto' }];

  it.each(rows)('records a $trigger compaction as started $trigger', async ({ trigger }) => {
    expect((await onlyCall(warmSession(trigger))).trigger).toBe(trigger);
  });
});

describe('cold compaction call', () => {
  it('marks a call that started after the window ran out cold', async () => {
    expect((await onlyCall(coldSession())).isWarm).toBe(false);
  });

  // 150,000 x 2e-6 + 20,000 x 10e-6 = 0.50.
  it('prices the whole summarised context of a cold call at the input price and the summary at the output price', async () => {
    expect((await onlyCall(coldSession())).cost?.point).toBeCloseTo(0.5, 9);
  });
});

describe('window of the last request', () => {
  // Criterion 3, and one case each side of both windows' bounds (Ruling S4). Every duration is 0, so the
  // call starts at the compaction's time.
  const rows: { name: string; window: '5m' | '1h'; afterMs: number; isWarm: boolean }[] = [
    { name: '6 minutes after the last request on a 5-minute window', window: '5m', afterMs: 6 * MIN, isWarm: false },
    { name: '6 minutes after the last request on a 1-hour window', window: '1h', afterMs: 6 * MIN, isWarm: true },
    { name: '4 min 59 s after the last request on a 5-minute window', window: '5m', afterMs: 299 * SEC, isWarm: true },
    { name: '5 min 1 s after the last request on a 5-minute window', window: '5m', afterMs: 301 * SEC, isWarm: false },
    { name: '59 minutes after the last request on a 1-hour window', window: '1h', afterMs: 59 * MIN, isWarm: true },
    { name: '61 minutes after the last request on a 1-hour window', window: '1h', afterMs: 61 * MIN, isWarm: false },
  ];

  it.each(rows)('judges a compaction $name warm $isWarm', async ({ window, afterMs, isWarm }) => {
    expect((await onlyCall(windowCase(window, afterMs, 0))).isWarm).toBe(isWarm);
  });
});

describe('recorded duration', () => {
  // Criterion 4 on the 5-minute window: 7 min - 3 min starts the call at 4 min (warm); 7 min - 1 min at 6 min (cold).
  const rows: { name: string; durationMs: number; isWarm: boolean }[] = [
    { name: '7 minutes after with a 3-minute duration is warm', durationMs: 3 * MIN, isWarm: true },
    { name: '7 minutes after with a 1-minute duration is cold', durationMs: MIN, isWarm: false },
  ];

  it.each(rows)('starts the call at the compaction time minus its duration: $name', async ({ durationMs, isWarm }) => {
    expect((await onlyCall(windowCase('5m', 7 * MIN, durationMs))).isWarm).toBe(isWarm);
  });
});

describe('request start', () => {
  // Ruling S2: the last request's record starts it at T0 and it replies at T0 + 3 min. The call starts at
  // T0 + 5.5 min: past the 5-minute window timed from the start, 2.5 minutes after the reply.
  it('times the window from the start of the last request, not its reply', async () => {
    const files = oneSession(
      ...recordedLines([{ id: 'msg_1', at: T0 + 3 * MIN, startAt: T0, usage: { write5m: 100_000 } }]),
      compactionWith(T0 + 330 * SEC, { ...standardNumbers('manual'), durationMs: 0 }),
      requestLine('msg_2', T0 + 7 * MIN, { write5m: 25_000 }),
    );

    expect((await onlyCall(files)).isWarm).toBe(false);
  });
});

describe('prices', () => {
  // Criterion 6: every shipped entry is unverified; 0.31 x 0.8 = 0.248, 0.31 x 1.25 = 0.3875.
  it('gives a call on an unverified price entry a range of 0.8 to 1.25 times its point', async () => {
    const cost = (await onlyCall(warmSession())).cost;

    expect({ low: cost?.low, high: cost?.high }).toEqual({ low: expect.closeTo(0.248, 9), high: expect.closeTo(0.3875, 9) });
  });

  it('gives a call on a model with no price-file entry its tokens and no cost', async () => {
    const call = await onlyCall(warmSession('manual', MODEL, PRICED));

    expect({ model: call.model, contextTokens: call.contextTokens, summaryTokens: call.summaryTokens, cost: call.cost }).toEqual({
      model: MODEL,
      contextTokens: 150_000,
      summaryTokens: 20_000,
      cost: null,
    });
  });
});

describe('a compaction recorded without the numbers', () => {
  // Criterion 7: an older Claude Code writes the compaction line without compactMetadata.
  it('gives it no compaction call', async () => {
    const files = oneSession(requestLine('msg_1', T0, { write5m: 100_000 }, PRICED), compaction(T0 + 2 * MIN), requestLine('msg_2', T0 + 3 * MIN, { write5m: 25_000 }, PRICED));

    expect(await entriesOf(files)).toEqual([]);
  });
});

describe('where the calls are', () => {
  it('gives a compaction in a subagent run a call on that run', async () => {
    const body = await detailOf(runCompaction);

    expect(body.subagents.flatMap((run) => run.compactionCalls.map((entry) => entry.call.contextTokens))).toEqual([150_000]);
  });

  it('gives a compaction no request follows a call', async () => {
    const entries = await entriesOf(oneSession(requestLine('msg_1', T0, { write5m: 100_000 }, PRICED), compactionWith(T0 + 2 * MIN, standardNumbers('manual'))));

    expect(entries.map((entry) => ({ ts: entry.ts, contextTokens: entry.call.contextTokens }))).toEqual([{ ts: T0 + 2 * MIN, contextTokens: 150_000 }]);
  });

  // fourCalls session X: A at T0 + 2 min (150,000) and B at T0 + 20 min (100,000).
  it('gives each compaction of a session its own call', async () => {
    const loaded = await loadFixture(fourCalls);
    const body = await getJson<SessionDetailResponse>(loaded.app, detailPath('sess-cx'));

    const found = body.compactionCalls.map((entry) => ({ ts: entry.ts, contextTokens: entry.call.contextTokens })).sort((x, y) => x.ts - y.ts);
    expect(found).toEqual([
      { ts: T0 + 2 * MIN, contextTokens: 150_000 },
      { ts: T0 + 20 * MIN, contextTokens: 100_000 },
    ]);
  });
});

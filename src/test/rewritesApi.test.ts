import { afterEach, describe, expect, it } from 'vitest';
import type { Rewrite, RewriteCause } from '../core/rewrites';
import type { RequestView } from '../core/sessions';
import type { SessionDetailResponse } from '../server/app';
import { compaction, detailPath, getJson, jsonl, loadFixture, oneSession, onlySessionDetail, removeTempDirs, SEC, T0, type Files, type Usage } from './jsonl';
import { MIN } from './replayFixtures';
import { recordedLines, type Turn } from './requestRecords';
import { requestLine, SWITCHED_MODEL } from './rewriteTotalsFixtures';

afterEach(removeTempDirs);

// Spec m4 Behaviour 1 to 8, Failure 21 to 24, through GET /api/sessions/:id: each request carries its
// rewrite (tokens, extra cost, cause, what changed, recorded or worked out, any second change).

const own = (body: { timelines: { requests: RequestView[] }[] }): RequestView[] => body.timelines.flatMap((t) => t.requests);

const runRequests = (body: SessionDetailResponse): RequestView[] => body.subagents.flatMap((run) => own(run));

function rewriteAt(requests: RequestView[], ts: number): Rewrite | null {
  const found = requests.find((r) => r.ts === ts);
  if (found === undefined) throw new Error(`no request at ${new Date(ts).toISOString()}`);
  return found.rewrite ?? null;
}

const rewritesIn = (requests: RequestView[]): Rewrite[] => requests.flatMap((r) => (r.rewrite === null || r.rewrite === undefined ? [] : [r.rewrite]));

async function detailOf(files: Files): Promise<SessionDetailResponse> {
  return (await onlySessionDetail(await loadFixture(files))) as SessionDetailResponse;
}

describe('rewritten tokens', () => {
  it('gives the request 79,000 rewritten tokens and marks it a rewrite', async () => {
    const body = await detailOf(
      oneSession(
        requestLine('msg_0', T0, { write5m: 100_000 }),
        requestLine('msg_1', T0 + 30 * SEC, { read: 100_000, write5m: 2_000 }),
        requestLine('msg_2', T0 + 60 * SEC, { read: 23_000, write5m: 82_000 }),
      ),
    );

    expect(rewriteAt(own(body), T0 + 60 * SEC)?.tokens).toBe(79_000);
  });
});

describe('rewrite threshold', () => {
  // Behaviour 2: after a request that cached 30,000, 1,800 rewritten tokens are no rewrite, 2,500 are one.
  const rows: { name: string; usage: Usage; tokens: number | null }[] = [
    { name: '1,800 rewritten tokens as no rewrite', usage: { read: 28_200, write5m: 1_800 }, tokens: null },
    { name: '2,500 rewritten tokens as a rewrite', usage: { read: 27_500, write5m: 2_500 }, tokens: 2_500 },
  ];

  it.each(rows)('counts $name', async ({ usage, tokens }) => {
    const body = await detailOf(oneSession(requestLine('msg_1', T0, { write5m: 30_000 }), requestLine('msg_2', T0 + 30 * SEC, usage)));

    expect(rewriteAt(own(body), T0 + 30 * SEC)?.tokens ?? null).toBe(tokens);
  });
});

describe('first writes', () => {
  it('gives the first request of a session no rewrite', async () => {
    const body = await detailOf(oneSession(requestLine('msg_1', T0, { write5m: 100_000 })));

    expect(rewriteAt(own(body), T0)).toBeNull();
  });

  it('gives the first request of a subagent run no rewrite', async () => {
    const body = await detailOf({
      'proj-a/sess-1.jsonl': jsonl(requestLine('msg_1', T0, { write5m: 100_000 })),
      'proj-a/sess-1/subagents/agent-a1.jsonl': jsonl(requestLine('msg_a1', T0 + 30 * SEC, { write5m: 100_000 })),
    });

    expect(rewriteAt(runRequests(body), T0 + 30 * SEC)).toBeNull();
  });
});

describe('forks', () => {
  // Failure 22. A copied entry carries forkedFrom { sessionId, messageUuid } and the fork's own
  // sessionId, as forkedSessions.test.ts writes it.
  const FORK_ID = 'fork-1';

  const copied = (lines: string[]): string[] =>
    lines.map((line, i) =>
      JSON.stringify({ ...(JSON.parse(line) as Record<string, unknown>), sessionId: FORK_ID, uuid: `copy-uuid-${i}`, forkedFrom: { sessionId: 'source-1', messageUuid: `source-uuid-${i}` } }),
    );

  async function forkDetail(lines: string[]): Promise<SessionDetailResponse> {
    const loaded = await loadFixture({ [`proj-a/${FORK_ID}.jsonl`]: jsonl(...lines) });
    return getJson<SessionDetailResponse>(loaded.app, detailPath(FORK_ID));
  }

  it('gives the first own request of a fork no rewrite', async () => {
    const body = await forkDetail([...copied([requestLine('msg_c1', T0, { write5m: 100_000 })]), requestLine('msg_f1', T0 + 60 * SEC, { write5m: 100_000 })]);

    expect(rewriteAt(own(body), T0 + 60 * SEC)).toBeNull();
  });

  it('counts no rewrite among the entries a fork copied', async () => {
    const body = await forkDetail([
      ...copied([requestLine('msg_c1', T0, { write5m: 100_000 }), requestLine('msg_c2', T0 + 30 * SEC, { write5m: 100_000 })]),
      requestLine('msg_f1', T0 + 60 * SEC, { read: 100_000 }),
    ]);

    expect(rewritesIn(own(body))).toEqual([]);
  });
});

describe('repeated message ids', () => {
  it('counts one rewrite for a request whose entry repeats three times', async () => {
    const repeat = requestLine('msg_2', T0 + 60 * SEC, { read: 23_000, write5m: 82_000 });
    const body = await detailOf(
      oneSession(requestLine('msg_0', T0, { write5m: 100_000 }), requestLine('msg_1', T0 + 30 * SEC, { read: 100_000, write5m: 2_000 }), repeat, repeat, repeat),
    );

    expect(rewritesIn(own(body)).map((r) => r.tokens)).toEqual([79_000]);
  });
});

describe('never a rewrite', () => {
  // Failure 24, after a request that cached 100,000.
  const rows: { name: string; usage: Usage }[] = [
    { name: 'whose context shrank to 41,500 tokens', usage: { read: 40_000, write5m: 1_500 } },
    { name: 'that wrote nothing', usage: { input: 10 } },
    { name: 'that read 120,000, more than was cached', usage: { read: 120_000, write5m: 5_000 } },
  ];

  it.each(rows)('gives no rewrite to a request $name', async ({ usage }) => {
    const body = await detailOf(oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + 30 * SEC, usage)));

    expect(rewriteAt(own(body), T0 + 30 * SEC)).toBeNull();
  });
});

describe('compaction', () => {
  it('gives the first request after a compaction the cause compaction', async () => {
    const body = await detailOf(oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), compaction(T0 + 30 * SEC), requestLine('msg_2', T0 + 60 * SEC, { write5m: 30_000 })));

    expect(rewriteAt(own(body), T0 + 60 * SEC)?.cause).toBe('compaction');
  });

  // Glossary, Rewrite: compared with the last request before the compaction, which cached 100,000; the
  // first request of that segment cached 10,000.
  it('compares the first request after a compaction with the last request before it', async () => {
    const body = await detailOf(
      oneSession(
        requestLine('msg_0', T0, { write5m: 10_000 }),
        requestLine('msg_1', T0 + 20 * SEC, { read: 10_000, write5m: 90_000 }),
        compaction(T0 + 30 * SEC),
        requestLine('msg_2', T0 + 60 * SEC, { write5m: 30_000 }),
      ),
    );

    expect(rewriteAt(own(body), T0 + 60 * SEC)?.tokens).toBe(30_000);
  });
});

describe('logs without request records', () => {
  // Failure 21: compaction, expiry on reply times and model switch are still worked out.
  const rows: { name: string; lines: string[]; at: number; cause: RewriteCause }[] = [
    {
      name: 'a compaction between the requests',
      lines: [requestLine('msg_1', T0, { write5m: 100_000 }), compaction(T0 + 30 * SEC), requestLine('msg_2', T0 + MIN, { write5m: 100_000 })],
      at: T0 + MIN,
      cause: 'compaction',
    },
    {
      name: 'replies 6 minutes apart on a 5-minute window',
      lines: [requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + 6 * MIN, { write5m: 100_000 })],
      at: T0 + 6 * MIN,
      cause: 'expiry',
    },
    {
      name: 'a model change a minute later',
      lines: [requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + MIN, { write5m: 100_000 }, SWITCHED_MODEL)],
      at: T0 + MIN,
      cause: 'model switch',
    },
    {
      name: 'no visible change a minute later',
      lines: [requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + MIN, { write5m: 100_000 })],
      at: T0 + MIN,
      cause: 'unknown',
    },
  ];

  it.each(rows)('gives the cause $cause for $name', async ({ lines, at, cause }) => {
    const body = await detailOf(oneSession(...lines));

    expect(rewriteAt(own(body), at)?.cause).toBe(cause);
  });

  it('says an unknown cause lacks the detail when the log has no request records', async () => {
    const body = await detailOf(oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + MIN, { write5m: 100_000 })));

    expect(rewriteAt(own(body), T0 + MIN)?.isDetailMissing).toBe(true);
  });
});

// Two recorded requests a minute apart on a 5-minute window: the first starts at T0 and replies 5 s
// later having written 100,000; the second starts at T0 + 60 s, reads nothing and writes 100,000.
const first = (fields: Partial<Turn> = {}): Turn => ({ id: 'msg_1', at: T0 + 5 * SEC, startAt: T0, usage: { write5m: 100_000 }, ...fields });
const second = (fields: Partial<Turn> = {}): Turn => ({ id: 'msg_2', at: T0 + 65 * SEC, startAt: T0 + 60 * SEC, usage: { write5m: 100_000 }, ...fields });

async function recordedRewrite(turns: Turn[], at: number): Promise<Rewrite | null> {
  return rewriteAt(own(await detailOf(oneSession(...recordedLines(turns)))), at);
}

describe('causes from request records', () => {
  // Behaviour 5, 6 and 8. changed is sorted; it is empty for every cause but early prefix change.
  const rows: { name: string; turns: Turn[]; at: number; cause: RewriteCause; changed: string[] }[] = [
    { name: 'a tools change', turns: [first(), second({ shape: 'more tools' })], at: T0 + 65 * SEC, cause: 'early prefix change', changed: ['tools'] },
    { name: 'a system prompt change', turns: [first(), second({ shape: 'other system' })], at: T0 + 65 * SEC, cause: 'early prefix change', changed: ['system prompt'] },
    { name: 'an earlier message change', turns: [first(), second({ messages: ['m0-edited', 'm1'] })], at: T0 + 65 * SEC, cause: 'early prefix change', changed: ['earlier messages'] },
    { name: 'an effort change', turns: [first(), second({ effort: 'high' })], at: T0 + 65 * SEC, cause: 'early prefix change', changed: ['settings'] },
    { name: 'a thinking change', turns: [first(), second({ thinking: 'disabled' })], at: T0 + 65 * SEC, cause: 'early prefix change', changed: ['settings'] },
    { name: 'a tools and an effort change', turns: [first(), second({ shape: 'more tools', effort: 'high' })], at: T0 + 65 * SEC, cause: 'early prefix change', changed: ['settings', 'tools'] },
    { name: 'no change', turns: [first(), second()], at: T0 + 65 * SEC, cause: 'unknown', changed: [] },
    { name: 'a model change inside the window', turns: [first(), second({ model: SWITCHED_MODEL })], at: T0 + 65 * SEC, cause: 'model switch', changed: [] },
    {
      name: 'a model change after the window',
      turns: [first(), second({ startAt: T0 + 6 * MIN, at: T0 + 6 * MIN + 10 * SEC, model: SWITCHED_MODEL })],
      at: T0 + 6 * MIN + 10 * SEC,
      cause: 'expiry',
      changed: [],
    },
    {
      name: 'a start 9.5 minutes after the previous start and 1.5 after its 8-minute reply',
      turns: [first({ at: T0 + 8 * MIN }), second({ startAt: T0 + 570 * SEC, at: T0 + 580 * SEC })],
      at: T0 + 580 * SEC,
      cause: 'expiry',
      changed: [],
    },
    {
      name: 'the same times with no record on the second request, timed on replies',
      turns: [first({ at: T0 + 8 * MIN }), { id: 'msg_2', at: T0 + 580 * SEC, usage: { write5m: 100_000 } }],
      at: T0 + 580 * SEC,
      cause: 'unknown',
      changed: [],
    },
  ];

  it.each(rows)('gives $cause for $name', async ({ turns, at, cause, changed }) => {
    const found = await recordedRewrite(turns, at);

    expect({ cause: found?.cause, changed: [...(found?.changed ?? ['no rewrite'])].sort() }).toEqual({ cause, changed });
  });

  it('says an unknown cause is no change when both records show none', async () => {
    const found = await recordedRewrite([first(), second()], T0 + 65 * SEC);

    expect({ cause: found?.cause, isDetailMissing: found?.isDetailMissing }).toEqual({ cause: 'unknown', isDetailMissing: false });
  });

  it('names the model switch as a second change on an expiry', async () => {
    const found = await recordedRewrite([first(), second({ startAt: T0 + 6 * MIN, at: T0 + 6 * MIN + 10 * SEC, model: SWITCHED_MODEL })], T0 + 6 * MIN + 10 * SEC);

    expect(found?.also).toContain('model switch');
  });
});

describe('recorded miss reasons', () => {
  // Behaviour 7: model_changed, system_changed, tools_changed and messages_changed decide the cause
  // when compaction and expiry do not apply; previous_message_not_found and unavailable do not.
  const rows: { name: string; turn: Turn; cause: RewriteCause; changed: string[]; isRecorded: boolean }[] = [
    { name: 'tools_changed', turn: second({ missReason: 'tools_changed' }), cause: 'early prefix change', changed: ['tools'], isRecorded: true },
    { name: 'system_changed', turn: second({ missReason: 'system_changed' }), cause: 'early prefix change', changed: ['system prompt'], isRecorded: true },
    { name: 'messages_changed', turn: second({ missReason: 'messages_changed' }), cause: 'early prefix change', changed: ['earlier messages'], isRecorded: true },
    { name: 'model_changed', turn: second({ missReason: 'model_changed' }), cause: 'model switch', changed: [], isRecorded: true },
    { name: 'previous_message_not_found over a tools change', turn: second({ missReason: 'previous_message_not_found', shape: 'more tools' }), cause: 'early prefix change', changed: ['tools'], isRecorded: false },
    { name: 'unavailable over a tools change', turn: second({ missReason: 'unavailable', shape: 'more tools' }), cause: 'early prefix change', changed: ['tools'], isRecorded: false },
  ];

  it.each(rows)('gives $cause, recorded $isRecorded, for a recorded $name', async ({ turn, cause, changed, isRecorded }) => {
    const found = await recordedRewrite([first(), turn], T0 + 65 * SEC);

    expect({ cause: found?.cause, changed: [...(found?.changed ?? ['no rewrite'])].sort(), isRecorded: found?.isRecorded }).toEqual({ cause, changed, isRecorded });
  });
});

describe('extra cost', () => {
  // claude-sonnet-5-5 in the shipped price file, as sessionNames.test.ts reads it: input 2 per million,
  // write 1h x2, read x0.05. 100,000 x 2e-6 x (2 - 0.05) = 0.39.
  it('prices a 100,000-token rewrite on a 1-hour write at 0.39', async () => {
    const body = await detailOf(oneSession(requestLine('msg_1', T0, { write1h: 100_000 }, 'claude-sonnet-5-5'), requestLine('msg_2', T0 + MIN, { write1h: 100_000 }, 'claude-sonnet-5-5')));

    expect(rewriteAt(own(body), T0 + MIN)?.extra?.point).toBeCloseTo(0.39, 9);
  });

  it('gives a rewrite on a model with no price-file entry its tokens and no extra cost', async () => {
    const body = await detailOf(oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + MIN, { write5m: 100_000 })));

    const found = rewriteAt(own(body), T0 + MIN);
    expect({ tokens: found?.tokens, extra: found?.extra }).toEqual({ tokens: 100_000, extra: null });
  });
});

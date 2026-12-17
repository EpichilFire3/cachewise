import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHistory, type PolicyId } from '../core/replay';
import { tokenTotal } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import type { SessionDetailResponse, SessionsResponse, SessionSummary } from '../server/app';
import { loadHistory } from '../server/history';
import { loadParseCache, saveParseCache, type ParseCache } from '../server/parseCache';
import {
  assistant,
  compaction,
  detailPath,
  fixtureDirs,
  getJson,
  HOUR,
  humanPrompt,
  jsonl,
  loadDirs,
  loadFixture,
  removeTempDirs,
  SEC,
  T0,
  taskNotification,
  toolUse,
  user,
  type Files,
  type Usage,
} from './jsonl';
import { textOf } from './liveFixtures';
import { MIN, policy, PRICES, req, session } from './replayFixtures';
import { sessionsMarkup } from './screens';
import { customTitle } from './titles';

// Spec Behaviour 11 and 12, Failure 36 and 37, and the parse-cache constraint: an entry copied into a
// fork belongs to its source session and counts as nothing in the fork. A copied entry carries
// forkedFrom { sessionId, messageUuid }, keeps the source's timestamp, message id and usage, and has
// the fork's own sessionId and a new uuid (bundle, round 3).

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const SOURCE_ID = 'source-1';
const FORK_ID = 'fork-1';
const SOURCE_FILE = `proj-a/${SOURCE_ID}.jsonl`;
const FORK_FILE = `proj-a/${FORK_ID}.jsonl`;
const TITLE = 'Compaction study';

function withFields(line: string, fields: Record<string, unknown>): string {
  return JSON.stringify({ ...(JSON.parse(line) as Record<string, unknown>), ...fields });
}

/** Entries as the source session wrote them. */
function written(lines: string[]): string[] {
  return lines.map((line, i) => withFields(line, { sessionId: SOURCE_ID, uuid: `source-uuid-${i}` }));
}

/** The same entries as the fork's file holds them. */
function copied(lines: string[]): string[] {
  return lines.map((line, i) =>
    withFields(line, {
      sessionId: FORK_ID,
      uuid: `copy-uuid-${i}`,
      forkedFrom: { sessionId: SOURCE_ID, messageUuid: `source-uuid-${i}` },
    }),
  );
}

// claude-sonnet-5-5 in the shipped price file, as sessionNames.test.ts reads it: input 2 and output 10
// per million, write 1h x2, read x0.05.
function sonnet(id: string, at: number, usage: Usage, stop = 'tool_use'): string {
  return assistant({ id, at, model: 'claude-sonnet-5-5', usage, stop });
}

/** 25 requests a minute apart from T0; the last ends its turn. */
const SOURCE_ENTRIES: string[] = [
  humanPrompt(T0 - SEC),
  ...Array.from({ length: 24 }, (_, i) => sonnet(`msg_s${i}`, T0 + i * MIN, { write1h: 1_000 })),
  sonnet('msg_s24', T0 + 24 * MIN, { write1h: 1_000 }, 'end_turn'),
];

/** The fork's first own request. */
const OWN = T0 + 2 * HOUR;

// Each own request: 100,000 x 0.1e-6 + 1,000 x 4e-6 + 100 x 10e-6 = 0.015, and 101,100 tokens.
const OWN_USAGE: Usage = { read: 100_000, write1h: 1_000, output: 100 };

const OWN_ENTRIES: string[] = [
  humanPrompt(OWN - SEC),
  sonnet('msg_f0', OWN, OWN_USAGE),
  sonnet('msg_f1', OWN + 1 * MIN, OWN_USAGE),
  sonnet('msg_f2', OWN + 2 * MIN, OWN_USAGE),
  sonnet('msg_f3', OWN + 3 * MIN, OWN_USAGE, 'end_turn'),
];

const forkAlone: Files = { [FORK_FILE]: jsonl(...copied(SOURCE_ENTRIES), ...OWN_ENTRIES) };

const sourceAndFork: Files = {
  ...forkAlone,
  [SOURCE_FILE]: jsonl(customTitle(TITLE, SOURCE_ID), ...written(SOURCE_ENTRIES)),
};

/** The same files with every entry recording the working folder /home/a/work/app. */
function inWorkingFolder(files: Files): Files {
  return Object.fromEntries(
    Object.entries(files).map(([path, text]) => [
      path,
      jsonl(
        ...text
          .split('\n')
          .filter((line) => line !== '')
          .map((line) => withFields(line, { cwd: '/home/a/work/app' })),
      ),
    ]),
  );
}

function summaryOf(body: SessionsResponse, id: string): SessionSummary {
  const found = body.sessions.find((s) => s.id === id);
  if (found === undefined) throw new Error(`the list has no session ${id}`);
  return found;
}

async function sessionsOf(files: Files): Promise<SessionsResponse> {
  const loaded = await loadFixture(files);
  return getJson<SessionsResponse>(loaded.app, '/api/sessions');
}

async function forkDetail(files: Files): Promise<SessionDetailResponse> {
  const loaded = await loadFixture(files);
  return getJson<SessionDetailResponse>(loaded.app, detailPath(FORK_ID));
}

describe('a fork in GET /api/sessions', () => {
  it('shows 4 requests for a fork that copies 25 and adds 4, and 25 for its source', async () => {
    const body = await sessionsOf(sourceAndFork);

    expect({ fork: summaryOf(body, FORK_ID).requestCount, source: summaryOf(body, SOURCE_ID).requestCount }).toEqual({ fork: 4, source: 25 });
  });

  it('counts 29 requests in the history total', async () => {
    const body = await sessionsOf(sourceAndFork);

    expect({ priced: body.totals.inputs.priced, unpriced: body.totals.inputs.unpriced }).toEqual({ priced: 29, unpriced: 0 });
  });

  it('starts the fork at its first own request', async () => {
    const body = await sessionsOf(sourceAndFork);

    expect(summaryOf(body, FORK_ID).startTs).toBe(OWN);
  });

  it('gives the fork the cost and tokens of its own requests', async () => {
    const fork = summaryOf(await sessionsOf(sourceAndFork), FORK_ID);

    expect({ cost: fork.cost.point, tokens: tokenTotal(fork.inputs.tokens) }).toEqual({ cost: expect.closeTo(0.06, 6), tokens: 404_400 });
  });

  // Behaviour 11: the project is named by the last folder of the working folder the logs record, here "app".
  it('names the source of the fork by the title, project and start of that session', async () => {
    const body = await sessionsOf(inWorkingFolder(sourceAndFork));

    expect(summaryOf(body, FORK_ID).forkedFrom).toEqual({ id: SOURCE_ID, session: { title: TITLE, project: 'app', startTs: T0 } });
  });

  it('gives the source session no fork source', async () => {
    const body = await sessionsOf(sourceAndFork);

    expect(summaryOf(body, SOURCE_ID).forkedFrom).toBeNull();
  });
});

describe('a fork in GET /api/sessions/:id', () => {
  it('has one timeline of its own requests, the first with no gap', async () => {
    const body = await forkDetail(sourceAndFork);

    expect(body.timelines.map((t) => t.requests.map((r) => ({ ts: r.ts, gapMs: r.gapMs })))).toEqual([
      [
        { ts: OWN, gapMs: null },
        { ts: OWN + 1 * MIN, gapMs: 60_000 },
        { ts: OWN + 2 * MIN, gapMs: 60_000 },
        { ts: OWN + 3 * MIN, gapMs: 60_000 },
      ],
    ]);
  });

  it('badges the first own request warm when its usage read the copied prefix', async () => {
    const body = await forkDetail(sourceAndFork);

    expect(body.timelines.flatMap((t) => t.requests).find((r) => r.ts === OWN)?.badge).toBe('warm');
  });

  // The copied end of turn at T0 + 24 min would open a gap that the fork's own first prompt closes.
  it('has only the away gap its own end of turn opens', async () => {
    const body = await forkDetail(sourceAndFork);

    expect(body.awayGaps.map((g) => ({ start: g.start, end: g.end }))).toEqual([{ start: OWN + 3 * MIN, end: null }]);
  });
});

describe('a fork whose source is not in the log folder', () => {
  it('still leaves out its copied entries', async () => {
    const body = await sessionsOf(forkAlone);

    expect(body.sessions.map((s) => ({ id: s.id, startTs: s.startTs, requests: s.requestCount }))).toEqual([
      { id: FORK_ID, startTs: OWN, requests: 4 },
    ]);
  });

  it('keeps the source id with no session to name it', async () => {
    const body = await sessionsOf(forkAlone);

    expect(summaryOf(body, FORK_ID).forkedFrom).toEqual({ id: SOURCE_ID, session: null });
  });
});

describe('a fork with no request of its own', () => {
  const copiesOnly: Files = { [FORK_FILE]: jsonl(...copied(SOURCE_ENTRIES)) };
  const rows: { name: string; files: Files; startTs: number | null }[] = [
    { name: 'no start time when it holds copies only', files: copiesOnly, startTs: null },
    {
      name: 'the time of its own prompt as its start when it has one',
      files: { [FORK_FILE]: jsonl(...copied(SOURCE_ENTRIES), humanPrompt(OWN)) },
      startTs: OWN,
    },
  ];

  it.each(rows)('shows 0 requests, 0 tokens and $name', async ({ files, startTs }) => {
    const body = await sessionsOf(files);

    expect(body.sessions.map((s) => ({ startTs: s.startTs, requests: s.requestCount, tokens: tokenTotal(s.inputs.tokens) }))).toEqual([
      { startTs, requests: 0, tokens: 0 },
    ]);
  });

  it('shows no requests on the Sessions screen', async () => {
    const loaded = await loadFixture(copiesOnly);

    expect(textOf(await sessionsMarkup(loaded, OWN))).toContain('no requests');
  });
});

describe('parseTranscript of copied entries', () => {
  const call = (name: string, input: Record<string, unknown>): string => assistant({ id: 'msg_1', at: T0, content: [toolUse('toolu_1', name, input)] });

  const rows: { name: string; line: string }[] = [
    { name: 'request', line: assistant({ id: 'msg_1', at: T0, stop: 'end_turn' }) },
    { name: 'human prompt', line: humanPrompt(T0) },
    { name: 'task notification', line: taskNotification(T0, 'toolu_1') },
    { name: 'subagent hand-back', line: user({ at: T0, content: 'result', origin: 'peer' }) },
    { name: 'background task', line: call('Bash', { command: 'make', run_in_background: true }) },
    { name: 'ScheduleWakeup call', line: call('ScheduleWakeup', { delaySeconds: 300 }) },
    { name: 'CronCreate call', line: call('CronCreate', { cron: '*/5 * * * *' }) },
  ];

  it.each(rows)('counts a copied $name as nothing', ({ line }) => {
    const parsed = parseTranscript(jsonl(...copied([line])));

    expect({ requests: parsed.requests, prompts: parsed.prompts, tasks: parsed.tasks, scheduleCalls: parsed.scheduleCalls }).toEqual({
      requests: [],
      prompts: [],
      tasks: [],
      scheduleCalls: [],
    });
  });

  it('adds nothing to the report counts for copied entries', () => {
    const parsed = parseTranscript(
      jsonl(
        ...copied([
          assistant({ id: 'msg_1', at: T0, usage: { unsplit: 300 } }),
          user({ at: T0 + SEC, content: 'continue', origin: 'auto-continuation' }),
          taskNotification(T0 + 2 * SEC, 'toolu_missing'),
        ]),
      ),
    );

    expect({
      unsplitWrites: parsed.counts.unsplitWrites,
      otherUser: parsed.counts.otherUser,
      orphanNotifications: parsed.counts.orphanNotifications,
    }).toEqual({ unsplitWrites: 0, otherUser: 0, orphanNotifications: 0 });
  });

  // In a real fork the copies are mixed with the fork's own entries.
  it('leaves out a copy that follows an own entry', () => {
    const [first = '', second = ''] = copied([assistant({ id: 'msg_1', at: T0 }), assistant({ id: 'msg_2', at: T0 + MIN })]);
    const parsed = parseTranscript(jsonl(first, assistant({ id: 'msg_own', at: OWN }), second));

    expect(parsed.requests.map((r) => r.ts)).toEqual([OWN]);
  });

  it('starts no new segment at a copied compaction marker', () => {
    const parsed = parseTranscript(
      jsonl(assistant({ id: 'msg_own1', at: OWN }), ...copied([compaction(T0)]), assistant({ id: 'msg_own2', at: OWN + MIN })),
    );

    expect(parsed.requests.map((r) => r.segment)).toEqual([0, 0]);
  });
});

describe('a fork under the replay policies', () => {
  // One copied request and one own request a minute later that read 100,000 tokens. Cold, the own
  // request writes its whole prefix: 100,000 x 1.25 = 0.125 and 100,000 x 2 = 0.2 at 1 per million.
  const rows: { id: PolicyId; point: number }[] = [
    { id: 'all5m', point: 0.125 },
    { id: 'all1h', point: 0.2 },
  ];

  it.each(rows)('prices the first own request as cold under $id', ({ id, point }) => {
    const fork = session(
      [...copied([req('msg_1', T0, { write1h: 100_000 })]), req('msg_own', T0 + 1 * MIN, { read: 100_000 })],
      [],
      FORK_ID,
    );

    const result = replayHistory([fork], PRICES);

    expect(policy(result, id).total.point).toBeCloseTo(point, 9);
  });
});

describe('a parse cache written before the fork rule', () => {
  // The parser before this ticket was version 2 and counted every entry of a fork as the fork's own:
  // the numbers it cached are those of the same entries without their forkedFrom field.
  it('is not used, so the fork shows only its own requests after a restart', async () => {
    const dirs = await fixtureDirs(sourceAndFork);
    await loadHistory(dirs.logDir, dirs.homeDir);
    const oldFork = parseTranscript(jsonl(...SOURCE_ENTRIES, ...OWN_ENTRIES));
    const oldCache: ParseCache = Object.fromEntries(
      Object.entries(await loadParseCache(dirs.homeDir)).map(([path, entry]) => [
        path,
        { ...entry, parsed: { ...(path.endsWith(`${FORK_ID}.jsonl`) ? oldFork : entry.parsed), parserVersion: 2 } },
      ]),
    );
    await saveParseCache(dirs.homeDir, oldCache);

    const restarted = await loadDirs(dirs);

    const body = await getJson<SessionsResponse>(restarted.app, '/api/sessions');
    expect({ fork: summaryOf(body, FORK_ID).requestCount, total: body.totals.inputs.priced }).toEqual({ fork: 4, total: 29 });
  });
});

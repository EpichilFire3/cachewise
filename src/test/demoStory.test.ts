import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN_HISTORY } from '../core/keepWarm';
import { inputTotal, type LiveCard } from '../core/live';
import { closedAwayGaps } from '../core/replay';
import type { RewriteCause } from '../core/rewrites';
import { sessionRequests as allRequests, type RequestView, type SessionView } from '../core/sessions';
import { compareOptions } from '../core/verdict';
import type { ReplayResponse, SessionsResponse } from '../server/app';
import { sampleText } from '../server/buildDemoLogs';
import { TICKER_SESSIONS } from '../server/demo';
import type { LiveResponse } from '../server/liveRoutes';
import { closeDemos, demoApp, entriesOf, stampOf, tickerSessionId, type DemoRig, type Entry } from './demoRig';
import { getJson, HOUR, own, removeTempDirs, SEC, tempDir } from './jsonl';
import { LIVE_NOW, liveOf } from './liveFixtures';
import { MIN, policy } from './replayFixtures';

// Ticket #60, spec e1-demo-story Behaviour 1 to 17 and Failure 18 to 21: the demo's working week, read on the
// shipped sample through the real app on prepareDemo's folders (demoRig.ts) and through the app's own
// functions. No test asserts a literal total, count or token figure of the sample (ledger Ruling 3): each
// asserts a spec threshold or promise, or compares the sample with itself. The clock is frozen (Date only) at the
// real instant the test starts, because Live takes a session's activity from its file's modification time
// (ledger Ruling 4); startup is that instant. The ticker's own requests, stamped at or after startup, are left out
// of per-session checks (ledger Ruling 10).

let start = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  start = Date.now();
});

afterEach(async () => {
  await closeDemos();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await removeTempDirs();
});

const ROOT = fileURLToPath(new URL('../../', import.meta.url)).replace(/[\\/]$/, '');
const DAY = 24 * HOUR;

// Behaviour 1: the session ids.
const A = '1a6e3c90-7b52-4f18-9d07-3e5c2b8f6a06';
const B = 'b4f60d83-1e57-42c9-9a08-5c2e8f1a7d05';
const C = '6d29f4b1-0c83-4e7a-a5f6-8b1d47e2c907';
const E = '5d90b3e2-6c14-4a77-8f3a-2b1e9c7d4a02';
const D = '2c8e41f7-93ab-4d06-a5e1-7f0b36d92c03';
const S1 = '3f1c9a7e-5b2d-4c8e-9a11-0d7e6b4a2c01';
const S2 = '7a42d0c6-18e3-4f5b-b2c9-6e91a0d35f02';
const S3 = '9e17c5a0-4d28-4b93-8c6f-1a3d70e5b204';

const SONNET = 'claude-sonnet-5-5';
const OPUS = 'claude-opus-5-5';

/** Behaviour 1's table. */
const SAMPLE: { key: string; id: string; title: string; cwd: string }[] = [
  { key: 'A', id: A, title: 'Try a Redis cache for sessions', cwd: '/home/demo/work/orchard-api' },
  { key: 'B', id: B, title: 'Rename the init command', cwd: '/home/demo/notes-cli' },
  { key: 'C', id: C, title: 'Upgrade the date library', cwd: '/home/demo/work/app' },
  { key: 'E', id: E, title: 'Fix the flaky invoice test', cwd: '/home/demo/work/orchard-api' },
  { key: 'D', id: D, title: 'Move the build over to Vite', cwd: '/home/demo/oss/app' },
  { key: 'S1', id: S1, title: 'Paginate the orders endpoint', cwd: '/home/demo/work/orchard-api' },
  { key: 'S2', id: S2, title: 'Add a dark mode switch to settings', cwd: '/home/demo/work/app' },
  { key: 'S3', id: S3, title: 'Draft the 0.3 release notes', cwd: '/home/demo/notes-cli' },
];

// The prompts the spec quotes (Behaviour 8, 9 and 10).
const LUNCH = 'Back from lunch. Where were we with the cursor tests?';
const MORNING = 'Morning. Pick the env variable bug up where we left it.';
const MCP = 'I added the Redis MCP server. Use it to check the session keys.';

const byId = <T extends { id: string }>(rows: T[]): T[] => [...rows].sort((a, b) => a.id.localeCompare(b.id));
const unique = <T>(values: T[]): T[] => [...new Set(values)];

/** The session as the demo's live state built it. */
function viewOf(rig: DemoRig, id: string): SessionView {
  const found = rig.live.history().sessions.find((s) => s.id === id);
  if (found === undefined) throw new Error(`the demo has no session ${id}`);
  return found;
}

/** The session's own requests from the shipped sample, by time: the ticker's, stamped at or after startup, left out. */
function sampleRequests(view: SessionView, startedAt: number): RequestView[] {
  return own(view)
    .filter((r) => r.ts < startedAt)
    .sort((a, b) => a.ts - b.ts);
}

/** The requests after an instant, by time. */
const after = (requests: RequestView[], at: number): RequestView[] => requests.filter((r) => r.ts > at);

function lastOf(requests: RequestView[]): RequestView {
  const last = requests.at(-1);
  if (last === undefined) throw new Error('no request');
  return last;
}

/** The session's closed away gaps, by start. */
const closedGapsOf = (view: SessionView): SessionView['awayGaps'] => view.awayGaps.filter((g) => g.end !== null).sort((a, b) => a.start - b.start);

const isOwnFile = (entry: Entry, id: string): boolean => (entry.file.split(/[\\/]/).at(-1) ?? '') === `${id}.jsonl`;

function contentOf(entry: Entry): unknown {
  const message = entry.value['message'];
  return typeof message === 'object' && message !== null ? (message as Record<string, unknown>)['content'] : undefined;
}

/** When the one user entry with this text in the session's own file was written (ledger Ruling 7). */
async function promptStamp(rig: DemoRig, id: string, text: string): Promise<number> {
  const stamps = (await entriesOf(rig.demo.logDir))
    .filter((entry) => isOwnFile(entry, id) && entry.value['type'] === 'user' && contentOf(entry) === text)
    .map(stampOf);
  if (stamps.length !== 1) throw new Error(`expected one prompt "${text}" in ${id}, found ${stamps.length}`);
  return stamps[0] ?? NaN;
}

function cardOf(body: LiveResponse, id: string): LiveCard {
  const found = body.cards.find((card) => card.sessionId === id);
  if (found === undefined) throw new Error(`Live shows no card for ${id}`);
  return found;
}

const sessionsOf = (rig: DemoRig): Promise<SessionsResponse> => getJson<SessionsResponse>(rig.app, '/api/sessions');
const replayOf = async (rig: DemoRig): Promise<ReplayResponse['replay']> => (await getJson<ReplayResponse>(rig.app, '/api/replay')).replay;

// Edge cases, Time: the criterion says "a demo started at any moment".
const MOMENTS: { name: string; at: number }[] = [
  { name: 'at noon', at: LIVE_NOW },
  { name: 'just after midnight', at: Date.parse('2026-12-09T00:01:00.000Z') },
  { name: 'on a leap day', at: Date.parse('2028-02-29T01:30:00.000Z') },
];

describe('demo sessions at any moment', () => {
  it.each(MOMENTS)('lists exactly the eight titles when started $name', async ({ at }) => {
    vi.setSystemTime(at);
    const rig = await demoApp(at);

    const body = await sessionsOf(rig);

    expect(body.sessions.map((s) => s.title).sort()).toEqual(SAMPLE.map((row) => row.title).sort());
  });

  // Ledger Ruling 9: two or more days is at or before startup less 48 hours.
  it.each(MOMENTS)('lists exactly A, B and C as started two or more days before a startup $name', async ({ at }) => {
    vi.setSystemTime(at);
    const rig = await demoApp(at);

    const body = await sessionsOf(rig);

    expect(
      body.sessions
        .filter((s) => s.startTs !== null && s.startTs <= at - 2 * DAY)
        .map((s) => s.id)
        .sort(),
    ).toEqual([A, B, C].sort());
  });
});

describe('the sample sessions', () => {
  it('names each session id with its title', async () => {
    const rig = await demoApp(start);

    const body = await sessionsOf(rig);

    expect(byId(body.sessions.map((s) => ({ id: s.id, title: s.title })))).toEqual(byId(SAMPLE.map((row) => ({ id: row.id, title: row.title }))));
  });

  it("records each session's working folder", async () => {
    const rig = await demoApp(start);

    const body = await sessionsOf(rig);

    expect(byId(body.sessions.map((s) => ({ id: s.id, projectPath: s.projectPath })))).toEqual(byId(SAMPLE.map((row) => ({ id: row.id, projectPath: row.cwd }))));
  });

  // Behaviour 1 and Technical constraints: S1 and S2 keep their ids and are the first and second ticker sessions.
  it('keeps S1 and S2 as the two ticker sessions', () => {
    const ids = [tickerSessionId(0), tickerSessionId(1)];

    expect(ids).toEqual([S1, S2]);
  });

  // Behaviour 2.
  it('finds exactly A, B and C last active two or more days before startup', async () => {
    const rig = await demoApp(start);

    const sessions = rig.live.history().sessions;

    expect(
      sessions
        .filter((s) => Math.max(...own(s).map((r) => r.ts)) <= start - 2 * DAY)
        .map((s) => s.id)
        .sort(),
    ).toEqual([A, B, C].sort());
  });

  // Behaviour 3.
  const windows: { key: string; id: string; windows: string[] }[] = [
    { key: 'A', id: A, windows: ['5m'] },
    { key: 'B', id: B, windows: ['5m'] },
    { key: 'C', id: C, windows: ['5m'] },
    { key: 'E', id: E, windows: ['5m'] },
    { key: 'D', id: D, windows: ['5m'] },
    { key: 'S1', id: S1, windows: ['5m'] },
    { key: 'S2', id: S2, windows: ['5m'] },
    { key: 'S3', id: S3, windows: ['1h'] },
  ];

  it.each(windows)('puts every sample request of $key on the $windows window', async ({ id, windows: expected }) => {
    const rig = await demoApp(start);

    const view = viewOf(rig, id);

    expect(unique(sampleRequests(view, start).map((r) => r.window))).toEqual(expected);
  });

  // Behaviour 3: D is the one exception, tested with the overnight resume below.
  const sonnet: { key: string; id: string }[] = [
    { key: 'A', id: A },
    { key: 'B', id: B },
    { key: 'C', id: C },
    { key: 'E', id: E },
    { key: 'S1', id: S1 },
    { key: 'S2', id: S2 },
    { key: 'S3', id: S3 },
  ];

  it.each(sonnet)('runs every sample request of $key on claude-sonnet-5-5', async ({ id }) => {
    const rig = await demoApp(start);

    const view = viewOf(rig, id);

    expect(unique(sampleRequests(view, start).map((r) => r.model))).toEqual([SONNET]);
  });

  // Behaviour 11.
  it('reads no request of E cold after its first write', async () => {
    const rig = await demoApp(start);

    const requests = sampleRequests(viewOf(rig, E), start);

    expect(
      requests
        .slice(1)
        .filter((r) => r.badge === 'cold')
        .map((r) => r.ts),
    ).toEqual([]);
  });

  // Behaviour 7 and the builder criterion: no session passes 200,000 tokens.
  it("keeps every session's largest prefix at or under 200,000 tokens", async () => {
    const rig = await demoApp(start);

    const sessions = rig.live.history().sessions;

    expect(
      sessions
        .filter(
          (s) =>
            Math.max(
              ...allRequests(s)
                .filter((r) => r.ts < start)
                .map((r) => inputTotal(r.tokens)),
            ) > 200_000,
        )
        .map((s) => s.id),
    ).toEqual([]);
  });
});

describe('the stories', () => {
  // Behaviour 8.
  it("ends S1's 45-minute away gap with the lunch prompt", async () => {
    const rig = await demoApp(start);
    const lunch = await promptStamp(rig, S1, LUNCH);

    const gaps = viewOf(rig, S1).awayGaps.filter((g) => g.end === lunch);

    expect(gaps.map((g) => (g.end ?? NaN) - g.start)).toEqual([45 * MIN]);
  });

  it('rewrites for expiry on the first request after the lunch break', async () => {
    const rig = await demoApp(start);
    const lunch = await promptStamp(rig, S1, LUNCH);

    const first = after(sampleRequests(viewOf(rig, S1), start), lunch)[0];

    expect(first?.rewrite?.cause).toBe('expiry');
  });

  // Ledger Ruling 2: near 150,000 is 135,000 to 165,000.
  it('starts the lunch break at a context near 150,000 tokens', async () => {
    const rig = await demoApp(start);
    const lunch = await promptStamp(rig, S1, LUNCH);
    const view = viewOf(rig, S1);
    const gapStart = view.awayGaps.find((g) => g.end === lunch)?.start ?? NaN;

    const context = inputTotal(lastOf(sampleRequests(view, start).filter((r) => r.ts <= gapStart)).tokens);

    expect(context).toBeGreaterThanOrEqual(135_000);
    expect(context).toBeLessThanOrEqual(165_000);
  });

  // Behaviour 9.
  it("ends D's 780-minute away gap with the morning prompt", async () => {
    const rig = await demoApp(start);
    const morning = await promptStamp(rig, D, MORNING);

    const gaps = viewOf(rig, D).awayGaps.filter((g) => g.end === morning);

    expect(gaps.map((g) => (g.end ?? NaN) - g.start)).toEqual([780 * MIN]);
  });

  it('rewrites for expiry on the first request after the overnight', async () => {
    const rig = await demoApp(start);
    const morning = await promptStamp(rig, D, MORNING);

    const first = after(sampleRequests(viewOf(rig, D), start), morning)[0];

    expect(first?.rewrite?.cause).toBe('expiry');
  });

  // Behaviour 10, model switch.
  it('rewrites for a model switch on the second request after the overnight, the first on claude-opus-5-5', async () => {
    const rig = await demoApp(start);
    const morning = await promptStamp(rig, D, MORNING);

    const second = after(sampleRequests(viewOf(rig, D), start), morning)[1];

    expect({ model: second?.model, cause: second?.rewrite?.cause }).toEqual({ model: OPUS, cause: 'model switch' });
  });

  // Behaviour 3: D uses claude-opus-5-5 from the second request of its first turn after the overnight to its end.
  it('switches D to claude-opus-5-5 from the second request after the overnight to its end', async () => {
    const rig = await demoApp(start);
    const morning = await promptStamp(rig, D, MORNING);
    const requests = sampleRequests(viewOf(rig, D), start);
    const switchAt = after(requests, morning)[1]?.ts ?? NaN;

    const models = {
      before: unique(requests.filter((r) => r.ts < switchAt).map((r) => r.model)),
      from: unique(requests.filter((r) => r.ts >= switchAt).map((r) => r.model)),
    };

    expect(models).toEqual({ before: [SONNET], from: [OPUS] });
  });

  // Behaviour 10, compaction: it outranks the expiry the 18-minute gap before D's last turn would give.
  it("opens D's last turn with a compaction rewrite", async () => {
    const rig = await demoApp(start);
    const view = viewOf(rig, D);
    const lastTurn = closedGapsOf(view).at(-1)?.end ?? NaN;

    const first = after(sampleRequests(view, start), lastTurn)[0];

    expect(first?.rewrite?.cause).toBe('compaction');
  });

  // Behaviour 10, early prefix change: the cache miss reason Claude Code records, read as a recorded cause.
  it("rewrites for a recorded early prefix change on the second request after A's MCP prompt", async () => {
    const rig = await demoApp(start);
    const mcp = await promptStamp(rig, A, MCP);

    const second = after(sampleRequests(viewOf(rig, A), start), mcp)[1];

    expect({ cause: second?.rewrite?.cause, isRecorded: second?.rewrite?.isRecorded }).toEqual({ cause: 'early prefix change', isRecorded: true });
  });

  // Behaviour 10, unknown. Turn t (from 0) begins where the away gap before it ends, the (t - 1)th closed gap.
  it("rewrites for an unknown cause with no recorded reason on the second request of C's turn 4", async () => {
    const rig = await demoApp(start);
    const view = viewOf(rig, C);
    const turn4 = closedGapsOf(view)[3]?.end ?? NaN;

    const second = after(sampleRequests(view, start), turn4)[1];

    expect({ cause: second?.rewrite?.cause, isRecorded: second?.rewrite?.isRecorded }).toEqual({ cause: 'unknown', isRecorded: false });
  });
});

describe('rewrites of every cause', () => {
  const causes: { cause: RewriteCause }[] = [{ cause: 'compaction' }, { cause: 'expiry' }, { cause: 'model switch' }, { cause: 'early prefix change' }, { cause: 'unknown' }];

  it.each(causes)('counts at least one $cause rewrite across the sessions', async ({ cause }) => {
    const rig = await demoApp(start);

    const body = await sessionsOf(rig);

    expect(body.totals.rewrites.causes.find((row) => row.cause === cause)?.count ?? 0).toBeGreaterThanOrEqual(1);
  });
});

describe('subagent runs', () => {
  it('gives subagent runs to S1 only', async () => {
    const rig = await demoApp(start);

    const body = await sessionsOf(rig);

    expect(body.sessions.filter((s) => s.subagentCount > 0).map((s) => s.id)).toEqual([S1]);
  });

  // Behaviour 12, in description order.
  it('gives S1 the three subagent runs of the spec', async () => {
    const rig = await demoApp(start);

    const tasks = viewOf(rig, S1).subagents.map((run) => run.task);

    expect([...tasks].sort((a, b) => (a?.description ?? '').localeCompare(b?.description ?? ''))).toEqual([
      { description: 'Check the dashboard client for paging code', agentType: 'Explore' },
      { description: 'Find every caller of the orders list', agentType: 'Explore' },
      { description: 'Run the orders tests', agentType: 'test-runner' },
    ]);
  });
});

describe('away gaps at startup', () => {
  it("closes at least the app's minimum for advice of non-busy away gaps", async () => {
    const rig = await demoApp(start);

    const closed = closedAwayGaps(rig.live.history().sessions);

    expect(closed.filter((g) => !g.busy).length).toBeGreaterThanOrEqual(MIN_HISTORY);
  });

  it('closes no busy away gap', async () => {
    const rig = await demoApp(start);

    const closed = closedAwayGaps(rig.live.history().sessions);

    expect(closed.filter((g) => g.busy).map((g) => g.end)).toEqual([]);
  });

  // Behaviour 4: S1's last reply, the sample's newest entry, moved to 3 minutes before startup.
  it("closes the away gap S1's last reply opened with the ticker's first prompt", async () => {
    const rig = await demoApp(start);

    const gaps = viewOf(rig, S1).awayGaps.filter((g) => g.start === start - 3 * MIN);

    expect(gaps.map((g) => g.end !== null)).toEqual([true]);
  });
});

describe('Live at startup', () => {
  // Behaviour 14.
  const states: { key: string; id: string; state: string }[] = [
    { key: 'S1', id: S1, state: 'waiting' },
    { key: 'S2', id: S2, state: 'waiting' },
    { key: 'S3', id: S3, state: 'working' },
  ];

  it.each(states)('shows $key $state at startup', async ({ id, state }) => {
    const rig = await demoApp(start);

    const body = await liveOf(rig.app);

    expect(cardOf(body, id).state).toBe(state);
  });

  // Ledger Ruling 2: S1's full 5 minutes exactly; about 1 minute is 30 to 90 s; about 54 minutes is 53 to 55.
  const left: { key: string; id: string; about: string; min: number; max: number }[] = [
    { key: 'S1', id: S1, about: 'its full 5 minutes', min: 5 * MIN, max: 5 * MIN },
    { key: 'S2', id: S2, about: 'about 1 minute', min: 30 * SEC, max: 90 * SEC },
    { key: 'S3', id: S3, about: 'about 54 minutes', min: 53 * MIN, max: 55 * MIN },
  ];

  it.each(left)('leaves $key $about of its window at startup', async ({ id, min, max }) => {
    const rig = await demoApp(start);

    const body = await liveOf(rig.app);

    const remaining = cardOf(body, id).expiresAt - start;
    expect(remaining).toBeGreaterThanOrEqual(min);
    expect(remaining).toBeLessThanOrEqual(max);
  });

  it('puts S3 on the 1-hour window', async () => {
    const rig = await demoApp(start);

    const body = await liveOf(rig.app);

    expect(cardOf(body, S3).window).toBe('1h');
  });

  const warm: { key: string; id: string }[] = [
    { key: 'S1', id: S1 },
    { key: 'S2', id: S2 },
    { key: 'S3', id: S3 },
  ];

  it.each(warm)('holds $key between 150,000 and 200,000 tokens at startup', async ({ id }) => {
    const rig = await demoApp(start);

    const body = await liveOf(rig.app);

    const tokens = inputTotal(cardOf(body, id).lastTokens);
    expect(tokens).toBeGreaterThanOrEqual(150_000);
    expect(tokens).toBeLessThanOrEqual(200_000);
  });

  // Behaviour 14: two waiting cards with opposite advice.
  const advice: { key: string; id: string; says: string; worthReturning: boolean }[] = [
    { key: 'S1', id: S1, says: 'it is worth returning', worthReturning: true },
    { key: 'S2', id: S2, says: 'it is fine to let it cool', worthReturning: false },
  ];

  it.each(advice)('advises $key that $says at startup', async ({ id, worthReturning }) => {
    const rig = await demoApp(start);

    const body = await liveOf(rig.app);

    expect(cardOf(body, id).recommendation?.worthReturning).toBe(worthReturning);
  });

  // Spec L1 Behaviour 10 (ticket #81): the number of counted breaks alone decides what a waiting card says. The
  // count is compared with the demo's own closed away gaps that had no background task running.
  it('gives each waiting card the number of counted breaks at startup', async () => {
    const rig = await demoApp(start);

    const body = await liveOf(rig.app);

    const counted = closedAwayGaps(rig.live.history().sessions).filter((g) => !g.busy).length;
    const waiting = body.cards.filter((card) => card.state === 'waiting').map((card) => ({ id: card.sessionId, counted: card.recommendation?.counted }));
    expect(byId(waiting)).toEqual(
      byId([
        { id: S1, counted },
        { id: S2, counted },
      ]),
    );
  });
});

describe('Live after startup', () => {
  // Failure 20: S3 leaves Live about 54 minutes after startup, so it is still there at 50.
  it('still shows S3 working 50 minutes after startup', async () => {
    const rig = await demoApp(start);
    vi.setSystemTime(start + 50 * MIN);

    const body = await liveOf(rig.app);

    expect(body.cards.filter((card) => card.sessionId === S3).map((card) => card.state)).toEqual(['working']);
  });

  it("shows only the ticker's sessions an hour after startup", async () => {
    const rig = await demoApp(start);
    vi.setSystemTime(start + 61 * MIN);

    const body = await liveOf(rig.app);

    expect(body.cards.filter((card) => card.sessionId !== S1 && card.sessionId !== S2).map((card) => card.sessionId)).toEqual([]);
  });
});

describe('the ticker', () => {
  // Behaviour 15, ledger Ruling 2: about the session's final context is within 2 percent of it.
  const ticked: { key: string; index: 0 | 1; id: string }[] = [
    { key: 'S1', index: 0, id: S1 },
    { key: 'S2', index: 1, id: S2 },
  ];

  it.each(ticked)("gives the ticker about $key's final context", async ({ index, id }) => {
    const rig = await demoApp(start);

    const final = inputTotal(lastOf(sampleRequests(viewOf(rig, id), start)).tokens);

    expect(TICKER_SESSIONS[index].context).toBeGreaterThanOrEqual(final * 0.98);
    expect(TICKER_SESSIONS[index].context).toBeLessThanOrEqual(final * 1.02);
  });
});

describe('Replay on the demo', () => {
  // Behaviour 16.
  it('sends more than zero smart keep-warm pings', async () => {
    const rig = await demoApp(start);

    const replay = await replayOf(rig);

    expect(policy(replay, 'smartKeepWarm').pings).toBeGreaterThan(0);
  });

  it('prices smart keep-warm differently from All 5-minute', async () => {
    const rig = await demoApp(start);

    const replay = await replayOf(rig);

    expect(Math.abs(policy(replay, 'smartKeepWarm').total.point - policy(replay, 'all5m').total.point)).toBeGreaterThan(0);
  });

  it('prices smart keep-warm below 0.95 times the cheapest of All 5-minute, All 1-hour and the fixed pings', async () => {
    const rig = await demoApp(start);

    const replay = await replayOf(rig);

    const cheapest = Math.min(policy(replay, 'all5m').total.point, policy(replay, 'all1h').total.point, policy(replay, 'fixedPings').total.point);
    expect(policy(replay, 'smartKeepWarm').total.point).toBeLessThan(0.95 * cheapest);
  });

  // Ticket #100: "the demo has a winner". Behaviour 54: an option "cheaper than what they did by more than the tie", 2%.
  it('has a setting to change that saves more than 2%', async () => {
    const rig = await demoApp(start);

    const { winner } = compareOptions(await replayOf(rig));

    expect(winner?.share ?? 0).toBeGreaterThan(0.02);
  });

  // Ledger Ruling 6: What-if prices one return at this median prefix (Behaviour 59, "Cost per return").
  it('names a median prefix of 100,000 tokens or more', async () => {
    const rig = await demoApp(start);

    const replay = await replayOf(rig);

    expect(replay.median?.tokens ?? 0).toBeGreaterThanOrEqual(100_000);
  });
});

describe('the builder', () => {
  // Failure 18, ledger Ruling 1: the invariant needs two runs.
  it('writes the same text on two runs', () => {
    const first = sampleText();

    const second = sampleText();

    expect(second).toBe(first);
  });

  it('writes the committed sample byte for byte', () => {
    const committed = readFileSync(join(ROOT, 'src', 'server', 'demoLogs.json'));

    const built = Buffer.from(sampleText(), 'utf8');

    expect(built.equals(committed)).toBe(true);
  });

  it('writes the same text whatever the clock reads', () => {
    vi.setSystemTime(LIVE_NOW);
    const first = sampleText();
    vi.setSystemTime(LIVE_NOW + 37 * HOUR + 13 * SEC);

    const second = sampleText();

    expect(second).toBe(first);
  });

  it('writes the same text whatever Math.random returns', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.125);
    const first = sampleText();
    random.mockReturnValue(0.875);

    const second = sampleText();

    expect(second).toBe(first);
  });

  it('writes the same text whatever the home folder is', async () => {
    vi.stubEnv('HOME', await tempDir());
    const first = sampleText();
    vi.stubEnv('HOME', await tempDir());

    const second = sampleText();

    expect(second).toBe(first);
  });
});

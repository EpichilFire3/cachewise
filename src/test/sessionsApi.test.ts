import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Badge, SessionView } from '../core/sessions';
import type { SessionsResponse } from '../server/app';
import {
  assistant,
  compaction,
  detailPath,
  getJson,
  HOUR,
  jsonl,
  loadDirs,
  loadFixture,
  oneSession,
  onlySessionDetail,
  removeTempDirs,
  SEC,
  T0,
  tempDir,
  writeTree,
  type Usage,
} from './jsonl';

afterEach(removeTempDirs);

// Spec Behaviour 1: 3 session files, one of which has 2 subagent run files.
const threeSessions = {
  'proj-a/sess-1.jsonl': jsonl(assistant({ id: 'msg_s1', at: T0 })),
  'proj-a/sess-1/subagents/agent-a1.jsonl': jsonl(assistant({ id: 'msg_a1', at: T0 + 10 * SEC })),
  'proj-a/sess-1/subagents/agent-a2.jsonl': jsonl(assistant({ id: 'msg_a2', at: T0 + 20 * SEC })),
  'proj-a/sess-2.jsonl': jsonl(assistant({ id: 'msg_s2', at: T0 + HOUR })),
  'proj-b/sess-3.jsonl': jsonl(assistant({ id: 'msg_s3', at: T0 + 2 * HOUR })),
};

describe('GET /api/sessions', () => {
  it('lists every session file in the log folder', async () => {
    const loaded = await loadFixture(threeSessions);

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.sessions).toHaveLength(3);
  });

  it('counts the subagent runs under each session', async () => {
    const loaded = await loadFixture(threeSessions);

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.sessions.map((s) => s.subagentCount).sort((a, b) => a - b)).toEqual([0, 0, 2]);
  });

  it('reports a log folder with transcripts as found', async () => {
    const loaded = await loadFixture(threeSessions);

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.found).toBe(true);
  });

  it('counts five assistant entries with two distinct message ids as two requests', async () => {
    const loaded = await loadFixture(
      oneSession(
        assistant({ id: 'msg_A', at: T0, usage: { input: 100 } }),
        assistant({ id: 'msg_A', at: T0, usage: { input: 100 } }),
        assistant({ id: 'msg_A', at: T0, usage: { input: 100 } }),
        assistant({ id: 'msg_B', at: T0 + 5 * SEC, usage: { input: 200 } }),
        assistant({ id: 'msg_B', at: T0 + 5 * SEC, usage: { input: 200 } }),
      ),
    );

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.sessions.map((s) => s.requestCount)).toEqual([2]);
  });

  it('totals say how many requests have no price', async () => {
    const loaded = await loadFixture({
      'proj-a/sess-1.jsonl': jsonl(assistant({ id: 'msg_1', at: T0 })),
      'proj-a/sess-2.jsonl': jsonl(assistant({ id: 'msg_2', at: T0 + HOUR }), assistant({ id: 'msg_3', at: T0 + HOUR + 10 * SEC })),
    });

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.totals.unpriced).toBe(3);
  });

  // Spec Failure 35: no transcripts in the log folder, or the folder is missing.
  const noLogRows: { name: string; prepare: (logDir: string) => Promise<void> }[] = [
    { name: 'missing', prepare: async () => {} },
    { name: 'empty', prepare: async (logDir) => { await mkdir(logDir, { recursive: true }); } },
    { name: 'holding no transcript', prepare: async (logDir) => { await writeTree(logDir, { 'proj-a/notes.txt': 'notes' }); } },
  ];

  it.each(noLogRows)('says no logs were found and names the folder checked when the log folder is $name', async ({ prepare }) => {
    const root = await tempDir();
    const logDir = join(root, 'logs');
    const homeDir = join(root, 'home');
    await mkdir(homeDir, { recursive: true });
    await prepare(logDir);
    const loaded = await loadDirs({ logDir, homeDir });

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect({ found: body.found, logDir: body.logDir, sessions: body.sessions }).toEqual({ found: false, logDir, sessions: [] });
  });
});

describe('GET /api/sessions/:id', () => {
  it('shows the subagent runs of a session as children', async () => {
    const loaded = await loadFixture(threeSessions);
    const parentId = loaded.history.sessions.find((s) => s.startTs === T0)!.id;

    const body = await getJson<SessionView>(loaded.app, detailPath(parentId));

    expect(body.subagents).toHaveLength(2);
  });

  it('counts a message id repeated in a session and its subagent run once in each file', async () => {
    const loaded = await loadFixture({
      'proj-a/sess-1.jsonl': jsonl(assistant({ id: 'msg_same', at: T0 })),
      'proj-a/sess-1/subagents/agent-a1.jsonl': jsonl(assistant({ id: 'msg_same', at: T0 + 10 * SEC })),
    });

    const body = await onlySessionDetail(loaded);

    expect([body.timelines.flatMap((t) => t.requests).length, body.subagents[0]?.requestCount]).toEqual([1, 1]);
  });

  it('shows no cost for each request whose model has no price', async () => {
    const loaded = await loadFixture(oneSession(assistant({ id: 'msg_1', at: T0 }), assistant({ id: 'msg_2', at: T0 + 10 * SEC })));

    const body = await onlySessionDetail(loaded);

    expect(body.timelines.flatMap((t) => t.requests).map((r) => r.cost)).toEqual([null, null]);
  });

  it('shows the requests of a session in time order', async () => {
    const loaded = await loadFixture(
      oneSession(
        assistant({ id: 'msg_1', at: T0 + 20 * SEC }),
        assistant({ id: 'msg_2', at: T0 }),
        assistant({ id: 'msg_3', at: T0 + 10 * SEC }),
      ),
    );

    const body = await onlySessionDetail(loaded);

    expect(body.timelines.flatMap((t) => t.requests).map((r) => r.ts)).toEqual([T0, T0 + 10 * SEC, T0 + 20 * SEC]);
  });

  // Spec Behaviour 20: cold = read no cache and wrote some; warm = read any; uncached = neither.
  // The request under test is second on its timeline (Ruling 4).
  const badgeRows: { name: string; usage: Usage; badge: Badge }[] = [
    { name: 'read cache', usage: { input: 10, read: 500 }, badge: 'warm' },
    { name: 'read cache and wrote cache', usage: { read: 500, write1h: 100 }, badge: 'warm' },
    { name: 'wrote 5-minute cache only', usage: { write5m: 100 }, badge: 'cold' },
    { name: 'wrote 1-hour cache only', usage: { write1h: 100 }, badge: 'cold' },
    { name: 'wrote cache with no TTL split only', usage: { unsplit: 100 }, badge: 'cold' },
    { name: 'neither read nor wrote cache', usage: { input: 10 }, badge: 'uncached' },
  ];

  it.each(badgeRows)('badges a request that $name as $badge', async ({ usage, badge }) => {
    const loaded = await loadFixture(
      oneSession(assistant({ id: 'msg_1', at: T0, usage: { write1h: 1000 } }), assistant({ id: 'msg_2', at: T0 + 10 * SEC, usage })),
    );

    const body = await onlySessionDetail(loaded);

    expect(body.timelines.flatMap((t) => t.requests).find((r) => r.ts === T0 + 10 * SEC)?.badge).toBe(badge);
  });

  it('splits a session at a compaction marker into two segments, each its own cache timeline', async () => {
    const loaded = await loadFixture(
      oneSession(
        assistant({ id: 'msg_1', at: T0, usage: { write1h: 1000 } }),
        compaction(T0 + 10 * SEC),
        assistant({ id: 'msg_2', at: T0 + 20 * SEC, usage: { write1h: 1000 } }),
      ),
    );

    const body = await onlySessionDetail(loaded);

    expect(
      [...body.timelines]
        .sort((a, b) => a.segment - b.segment)
        .map((t) => ({ segment: t.segment, requests: t.requests.map((r) => ({ ts: r.ts, gapMs: r.gapMs })) })),
    ).toEqual([
      { segment: 0, requests: [{ ts: T0, gapMs: null }] },
      { segment: 1, requests: [{ ts: T0 + 20 * SEC, gapMs: null }] },
    ]);
  });

  it('gives the first request on a timeline no gap and the next the time since it', async () => {
    const loaded = await loadFixture(oneSession(assistant({ id: 'msg_1', at: T0 }), assistant({ id: 'msg_2', at: T0 + 30 * SEC })));

    const body = await onlySessionDetail(loaded);

    expect(body.timelines.flatMap((t) => t.requests).map((r) => r.gapMs)).toEqual([null, 30_000]);
  });
});

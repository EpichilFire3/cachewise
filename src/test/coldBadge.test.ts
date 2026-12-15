import { afterEach, describe, expect, it } from 'vitest';
import type { Badge, RequestView } from '../core/sessions';
import type { SessionDetailResponse } from '../server/app';
import { assistant, compaction, detailPath, getJson, jsonl, loadFixture, oneSession, onlySessionDetail, removeTempDirs, SEC, T0, type Usage } from './jsonl';

afterEach(removeTempDirs);

// Spec m4 Behaviour 14: for a request with a request before it that is not its first write and not the
// first after a compaction, cold when it read less than half of what the request before it had cached
// (reads plus writes), otherwise warm. A first write, the first request after a compaction and a request
// whose request before it cached nothing keep the existing rule (cold: read none and wrote some; warm:
// read any; uncached: neither). A request that reads and writes nothing is uncached.

const a = (id: string, at: number, usage: Usage): string => assistant({ id, at, usage });

function badgeAt(requests: RequestView[], ts: number): Badge {
  const found = requests.find((r) => r.ts === ts);
  if (found === undefined) throw new Error(`no request at ${new Date(ts).toISOString()}`);
  return found.badge;
}

const own = (body: { timelines: { requests: RequestView[] }[] }): RequestView[] => body.timelines.flatMap((t) => t.requests);

/** 23,000 read and 267,000 written: under half of 290,000, though it read some. */
const SPEC_EXAMPLE: Usage = { read: 23_000, write1h: 267_000 };

describe('half rule', () => {
  // After a request that cached 290,000.
  const rows: { name: string; usage: Usage; badge: Badge }[] = [
    { name: 'read 23,000 and wrote 267,000', usage: SPEC_EXAMPLE, badge: 'cold' },
    { name: 'read 145,000, half, and wrote 145,000', usage: { read: 145_000, write1h: 145_000 }, badge: 'warm' },
    { name: 'read 144,999, one under half, and wrote 145,001', usage: { read: 144_999, write1h: 145_001 }, badge: 'cold' },
    { name: 'read all 290,000', usage: { read: 290_000 }, badge: 'warm' },
    { name: 'read and wrote nothing', usage: { input: 10 }, badge: 'uncached' },
  ];

  it.each(rows)('badges a request that $name as $badge', async ({ usage, badge }) => {
    const loaded = await loadFixture(oneSession(a('msg_1', T0, { write1h: 290_000 }), a('msg_2', T0 + 10 * SEC, usage)));

    const body = await onlySessionDetail(loaded);

    expect(badgeAt(own(body), T0 + 10 * SEC)).toBe(badge);
  });
});

describe('existing rule', () => {
  const rows: { name: string; lines: string[]; at: number; badge: Badge }[] = [
    { name: 'the first request of a session that read 23,000 and wrote 267,000', lines: [a('msg_1', T0, SPEC_EXAMPLE)], at: T0, badge: 'warm' },
    {
      name: 'the first request after a compaction that read 23,000 of the 290,000 cached before it',
      lines: [a('msg_1', T0, { write1h: 290_000 }), compaction(T0 + 5 * SEC), a('msg_2', T0 + 10 * SEC, SPEC_EXAMPLE)],
      at: T0 + 10 * SEC,
      badge: 'warm',
    },
    {
      name: 'a request that read none and wrote 1,000 after one that cached nothing',
      lines: [a('msg_1', T0, { input: 10 }), a('msg_2', T0 + 10 * SEC, { write1h: 1_000 })],
      at: T0 + 10 * SEC,
      badge: 'cold',
    },
  ];

  it.each(rows)('badges $name $badge', async ({ lines, at, badge }) => {
    const loaded = await loadFixture(oneSession(...lines));

    const body = await onlySessionDetail(loaded);

    expect(badgeAt(own(body), at)).toBe(badge);
  });

  it('badges the first request of a subagent run that read cache warm', async () => {
    const loaded = await loadFixture({
      'proj-a/sess-1.jsonl': jsonl(a('msg_1', T0, { write1h: 290_000 })),
      'proj-a/sess-1/subagents/agent-a1.jsonl': jsonl(a('msg_a1', T0 + 10 * SEC, SPEC_EXAMPLE)),
    });

    const body = await onlySessionDetail(loaded);

    expect(badgeAt(body.subagents.flatMap((run) => own(run)), T0 + 10 * SEC)).toBe('warm');
  });

  it('badges the first own request of a fork that read cache warm', async () => {
    const copy = JSON.stringify({
      ...(JSON.parse(a('msg_c1', T0, { write1h: 290_000 })) as Record<string, unknown>),
      sessionId: 'fork-1',
      uuid: 'copy-uuid-0',
      forkedFrom: { sessionId: 'source-1', messageUuid: 'source-uuid-0' },
    });
    const loaded = await loadFixture({ 'proj-a/fork-1.jsonl': jsonl(copy, a('msg_f1', T0 + 10 * SEC, SPEC_EXAMPLE)) });

    const body = await getJson<SessionDetailResponse>(loaded.app, detailPath('fork-1'));

    expect(badgeAt(own(body), T0 + 10 * SEC)).toBe('warm');
  });
});

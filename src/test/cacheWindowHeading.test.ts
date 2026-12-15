import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { windowHeading } from '../core/wording';
import { compaction, HOUR, jsonl, loadFixture, oneSession, onlyId, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN, req, session } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';
import { detailMarkup } from './screens';
import { metaJson, runPaths } from './titles';

// Spec Behaviour 11 to 13 and Failure 24: each cache timeline's heading names its window, each change
// with the time of the first request on the new window, only windows a write recorded. TZ is pinned to
// UTC, so T0 reads 10:00 (ledger Ruling C3); several changes are joined as in the spec's example
// "1-hour window, 5-minute window from 14:02" (Ruling C2). A timeline heading on the page is an h1 to
// h6 element (Ruling C1).

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await removeTempDirs();
});

const rows: { name: string; lines: string[]; segment: number; heading: string }[] = [
  {
    name: 'every request wrote to the 5-minute window',
    lines: [req('msg_1', T0, { write5m: 100_000 }), req('msg_2', T0 + MIN, { read: 100_000, write5m: 1_000 })],
    segment: 0,
    heading: '5-minute window',
  },
  {
    name: 'every request wrote to the 1-hour window',
    lines: [req('msg_1', T0, { write1h: 100_000 }), req('msg_2', T0 + MIN, { read: 100_000, write1h: 1_000 })],
    segment: 0,
    heading: '1-hour window',
  },
  {
    name: 'the window changed from 1 hour to 5 minutes',
    lines: [req('msg_1', T0, { write1h: 100_000 }), req('msg_2', T0 + 2 * MIN, { read: 100_000, write5m: 1_000 })],
    segment: 0,
    heading: '1-hour window, 5-minute window from 10:02',
  },
  {
    name: 'the window changed twice',
    lines: [
      req('msg_1', T0, { write5m: 100_000 }),
      req('msg_2', T0 + 5 * MIN, { read: 100_000, write1h: 1_000 }),
      req('msg_3', T0 + 10 * MIN, { read: 101_000, write5m: 1_000 }),
    ],
    segment: 0,
    heading: '5-minute window, 1-hour window from 10:05, 5-minute window from 10:10',
  },
  {
    // Behaviour 13: 5 minutes if it wrote any 5-minute tokens.
    name: 'a request wrote both 5-minute and 1-hour tokens',
    lines: [req('msg_1', T0, { write1h: 100_000 }), req('msg_2', T0 + 4 * MIN, { read: 100_000, write5m: 10, write1h: 1_000 })],
    segment: 0,
    heading: '1-hour window, 5-minute window from 10:04',
  },
  {
    // Behaviour 13: a request that wrote nothing is on the window of the last write on its segment.
    name: 'a request between two writes wrote nothing',
    lines: [req('msg_1', T0, { write5m: 100_000 }), req('msg_2', T0 + MIN, { read: 100_000 }), req('msg_3', T0 + 2 * MIN, { read: 100_000, write5m: 1_000 })],
    segment: 0,
    heading: '5-minute window',
  },
  {
    // Behaviour 13: requests before the first write add nothing; the heading starts with the first write's window.
    name: 'the first requests wrote nothing',
    lines: [req('msg_1', T0, { input: 50 }), req('msg_2', T0 + MIN, { input: 60 }), req('msg_3', T0 + 3 * MIN, { write5m: 100_000 })],
    segment: 0,
    heading: '5-minute window',
  },
  {
    name: 'no request wrote',
    lines: [req('msg_1', T0, { input: 50 }), req('msg_2', T0 + MIN, { input: 60 })],
    segment: 0,
    heading: 'no cache write',
  },
  {
    name: 'a compaction began a segment whose first request wrote nothing',
    lines: [
      req('msg_1', T0, { write5m: 100_000 }),
      compaction(T0 + 30 * SEC),
      req('msg_2', T0 + MIN, { input: 50 }),
      req('msg_3', T0 + 2 * MIN, { write1h: 30_000 }),
    ],
    segment: 1,
    heading: '1-hour window',
  },
  {
    name: 'a compaction began a segment on which no request wrote',
    lines: [req('msg_1', T0, { write5m: 100_000 }), compaction(T0 + 30 * SEC), req('msg_2', T0 + MIN, { input: 50 })],
    segment: 1,
    heading: 'no cache write',
  },
  {
    // Ruling on #42 (Round 3): a timeline whose cache writes are all unsplit says "window not in the log" (Failure 25).
    name: 'every write was unsplit',
    lines: [req('msg_1', T0, { unsplit: 100_000 }), req('msg_2', T0 + MIN, { read: 100_000, unsplit: 1_000 })],
    segment: 0,
    heading: 'window not in the log',
  },
  {
    // Ruling on #42 (Round 3): unsplit writes before the first split write add nothing to the heading.
    name: 'an unsplit write came before a 5-minute write',
    lines: [req('msg_1', T0, { unsplit: 100_000 }), req('msg_2', T0 + 2 * MIN, { read: 100_000, write5m: 1_000 })],
    segment: 0,
    heading: '5-minute window',
  },
  {
    // Ruling on #42 (Round 3): an unsplit write after a split one keeps the last recorded window.
    name: 'an unsplit write came after a 5-minute write',
    lines: [req('msg_1', T0, { write5m: 100_000 }), req('msg_2', T0 + MIN, { read: 100_000, unsplit: 1_000 })],
    segment: 0,
    heading: '5-minute window',
  },
  {
    // Ruling on #42 (Round 3): the unsplit write keeps the 1-hour window; the change is at the 5-minute request.
    name: 'a 1-hour write, an unsplit write, then a 5-minute write',
    lines: [
      req('msg_1', T0, { write1h: 100_000 }),
      req('msg_2', T0 + 2 * MIN, { read: 100_000, unsplit: 1_000 }),
      req('msg_3', T0 + 4 * MIN, { read: 101_000, write5m: 1_000 }),
    ],
    segment: 0,
    heading: '1-hour window, 5-minute window from 10:04',
  },
];

describe('windowHeading', () => {
  it.each(rows)('gives the heading $heading to a timeline where $name', ({ lines, segment, heading }) => {
    const timeline = session(lines).timelines.find((t) => t.segment === segment);
    if (timeline === undefined) throw new Error(`the fixture has no timeline for segment ${segment}`);

    expect(windowHeading(timeline)).toBe(heading);
  });
});

const SCREEN_NOW = T0 + HOUR;

/** The text of every h1 to h6 element on the page. */
function headings(markup: string): string[] {
  return [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => textOf(m[2] ?? ''));
}

async function pageOf(files: Files): Promise<string> {
  const loaded = await loadFixture(files);
  return detailMarkup(loaded, onlyId(loaded), SCREEN_NOW);
}

describe('session page timeline headings', () => {
  it('says 5-minute window in the heading of a subagent run whose requests all wrote to the 5-minute window', async () => {
    // The session's own timeline is on the 1-hour window, so only the run's heading can say 5 minutes.
    const paths = runPaths('proj-a', 'sess-win', 'agent-w1');
    const files: Files = {
      [paths.session]: jsonl(requestLine('msg_s0', T0, { write1h: 100_000 }), requestLine('msg_s1', T0 + 10 * MIN, { read: 100_000, write1h: 1_000 })),
      [paths.run]: jsonl(requestLine('msg_r0', T0 + MIN, { write5m: 50_000 }), requestLine('msg_r1', T0 + 2 * MIN, { read: 50_000, write5m: 1_000 })),
      [paths.meta]: metaJson({ description: 'Index the repo', agentType: 'Explore' }),
    };

    const shown = headings(await pageOf(files));

    expect({ fiveMinute: shown.some((h) => h.includes('5-minute window')), oneHour: shown.some((h) => h.includes('1-hour window')) }).toEqual({
      fiveMinute: true,
      oneHour: true,
    });
  });

  it('says no cache write and no 1-hour window in the headings of a session on which no request wrote', async () => {
    const shown = headings(await pageOf(oneSession(requestLine('msg_1', T0, { input: 50 }), requestLine('msg_2', T0 + MIN, { input: 60 }))));

    expect({ noWrite: shown.some((h) => h.includes('no cache write')), oneHour: shown.some((h) => h.includes('1-hour window')) }).toEqual({
      noWrite: true,
      oneHour: false,
    });
  });

  it('says window not in the log, and neither no cache write nor 1-hour window, in the headings of a session whose writes are all unsplit', async () => {
    // Ruling on #42 (Round 3) and Failure 24: the 1-hour fallback is never shown as a fact.
    const shown = headings(await pageOf(oneSession(requestLine('msg_1', T0, { unsplit: 100_000 }), requestLine('msg_2', T0 + MIN, { read: 100_000, unsplit: 1_000 }))));

    expect({
      notInLog: shown.some((h) => h.includes('window not in the log')),
      noWrite: shown.some((h) => h.includes('no cache write')),
      oneHour: shown.some((h) => h.includes('1-hour window')),
    }).toEqual({ notInLog: true, noWrite: false, oneHour: false });
  });
});

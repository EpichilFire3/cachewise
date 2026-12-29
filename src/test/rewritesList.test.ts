import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { restoreStorage } from './displayModeRig';
import { assistant, compaction, HOUR, humanPrompt, jsonl, loadFixture, oneSession, onlyId, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';
import { detailMarkup, hovers, popovers } from './screens';
import { onSessionPage, pressNamed, requestColumn, requestRows, requestsTables, TECHNICAL } from './sessionPageRig';
import { customTitle, metaJson, runPaths } from './titles';

// The re-reads of a session in the one Requests table of its page (spec ui-declutter-and-cache-actions Behaviour 52: it
// opens on the chip "Re-reads", and there is no separate table of re-reads), with spec m4 Behaviour 12, 13 and Failure 18
// and 20. Every request uses a model with no price-file entry, so each cost reads "no price". Token counts are matched as
// rounded ones, "100k" being 100K in lower case. TZ is pinned to UTC, so T0 reads 10:00.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  restoreStorage();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const SCREEN_NOW = T0 + HOUR;
const SESSION_ID = 'sess-rw';
const paths = runPaths('proj-a', SESSION_ID, 'agent-r1');

async function pageOf(files: Files): Promise<string> {
  const loaded = await loadFixture(files);
  return detailMarkup(loaded, onlyId(loaded), SCREEN_NOW);
}

// Two re-reads of the session's own conversation, none a cause the records could show (no request records): at T0 + 1 min
// (100,000 cached, 21,000 read: 79,000) and at T0 + 4 min (100,000 cached, 55,000 read: 45,000). Its last request read all.
const twoReReads: Files = {
  [paths.session]: jsonl(
    customTitle('Re-read study', SESSION_ID),
    humanPrompt(T0 - SEC),
    requestLine('msg_s0', T0, { write5m: 100_000 }),
    requestLine('msg_s1', T0 + MIN, { read: 21_000, write5m: 79_000 }),
    requestLine('msg_s2', T0 + 4 * MIN, { read: 55_000, write5m: 45_000 }),
    requestLine('msg_s3', T0 + 5 * MIN, { read: 100_000 }),
  ),
};

/** One session, one re-read of 79,000 tokens a minute after the first request. */
const oneReRead: Files = oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + MIN, { read: 21_000, write5m: 79_000 }));

// Ticket #73, Behaviour 32: an unknown cause reads "Cause not found: <the reason>".
const LACKS_DETAIL = 'cause not found: the log lacks the detail';

describe('the re-reads in the Requests table', () => {
  it('are the rows the table opens on, the first request not among them', async () => {
    const times = requestColumn(await pageOf(twoReReads), 'time').map((cell) => /\b\d\d:\d\d\b/.exec(cell)?.[0]);

    expect(times.sort()).toEqual(['10:01', '10:04']);
  });

  it('say why in the Why re-read column', async () => {
    expect(requestColumn(await pageOf(oneReRead), 'why re-read')).toEqual([expect.stringContaining(LACKS_DETAIL)]);
  });

  // Ticket #104, Behaviour 94: under the chip "Re-reads" the figure columns are "Tokens re-read" and "Extra cost". Of the
  // 100,000 cached the request read 21,000 and wrote the other 79,000 again.
  it('show their tokens and no price for a model with no price-file entry', async () => {
    const page = await pageOf(oneReRead);

    expect({ tokens: requestColumn(page, 'tokens re-read'), extra: requestColumn(page, 'extra cost') }).toEqual({ tokens: ['79k'], extra: [expect.stringMatching(/^no price/)] });
  });

  // 403 requests five seconds apart: a first write of 100,000, warm reads of the 100,000, and one re-read at position 201
  // (0-based), which is on neither the first nor the last 25 rows.
  it('are listed wherever they stand in a long session', async () => {
    const files = oneSession(
      ...Array.from({ length: 403 }, (_, i) =>
        requestLine(`msg_l${i}`, T0 + i * 5 * SEC, i === 0 ? { write5m: 100_000 } : i === 201 ? { read: 33_000, write5m: 67_000 } : { read: 100_000 }),
      ),
    );

    expect(requestColumn(await pageOf(files), 'why re-read')).toEqual([expect.stringContaining(LACKS_DETAIL)]);
  });

  // Behaviour 52: "The page has one Requests table: no separate table of re-reads and no Away gaps panel." The session has
  // a re-read after a 7-minute break, which each of the two would have shown.
  it('stand in the one table of the page, with no Away gaps panel', async () => {
    const page = await pageOf(
      oneSession(
        assistant({ id: 'msg_1', at: T0, stop: 'end_turn', usage: { write5m: 100_000 } }),
        humanPrompt(T0 + 7 * MIN),
        requestLine('msg_2', T0 + 7 * MIN + SEC, { write5m: 100_000 }),
      ),
    );

    const text = textOf(page);
    expect({ tables: requestsTables(page), rows: requestRows(page).length, away: text.includes('away gap'), rewrites: text.includes('rewrite') }).toEqual({
      tables: 1,
      rows: 1,
      away: false,
      rewrites: false,
    });
  });

  // Spec ui-declutter-and-cache-actions Behaviour 6: a tooltip holds the exact count behind a rounded figure and no advice.
  it('carry no word on the cause in a hover', async () => {
    const tips = popovers(await pageOf(oneReRead)).map((h) => h.toLowerCase());

    expect({ counts: tips.some((h) => /^[\d,]+ tokens\.$/.test(h)), cause: tips.filter((h) => /cachewise|cause|\blog\b/.test(h)) }).toEqual({ counts: true, cause: [] });
  });
});

describe('a session with no re-read', () => {
  // Spec ui-declutter-and-cache-actions Failure 15: its Requests table opens on "All".
  it('opens its Requests table on all its requests', async () => {
    const quiet = await pageOf(oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + MIN, { read: 100_000 })));

    expect(requestRows(quiet)).toHaveLength(2);
  });
});

// Subagent runs keep their name on the page: ticket #50, Behaviour 13, the agent type, then the description.
describe('a subagent run that re-read its conversation', () => {
  it('is named by its agent type, then its description', async () => {
    const text = textOf(
      await pageOf({
        ...twoReReads,
        [paths.run]: jsonl(requestLine('msg_r0', T0 + 2 * MIN, { write5m: 50_000 }), requestLine('msg_r1', T0 + 3 * MIN, { read: 19_000, write5m: 31_000 })),
        [paths.meta]: metaJson({ description: 'Index the repo', agentType: 'Explore' }),
      }),
    );

    const type = text.indexOf('explore');
    const description = text.indexOf('index the repo');
    expect({ type: type >= 0, description: description >= 0, typeFirst: type < description }).toEqual({ type: true, description: true, typeFirst: true });
  });
});

describe('compaction', () => {
  // m4 Behaviour 13, by the stems of Ruling 2: the compaction's own call is not in the log, so not in the cost. Behaviour
  // 52 gives the note no column, so it is read on the page with the technical columns shown.
  it('says on the page that the compaction call is not in the log or the cost', async () => {
    const files = oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), compaction(T0 + 30 * SEC), requestLine('msg_2', T0 + MIN, { write5m: 30_000 }));

    const places = await onSessionPage(files, async (page) => {
      await pressNamed(page.root, TECHNICAL);
      const markup = page.markup();
      return [textOf(markup), ...hovers(markup).map((h) => h.toLowerCase())];
    });

    expect(places.some((p) => /compaction[^.]{0,40}\blog\b[^.]{0,40}\bcost\b/.test(p))).toBe(true);
  });
});

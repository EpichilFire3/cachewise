import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompactionNumbers } from '../core/transcript';
import { coldSession, warmSession, warmSessionWithoutNumbers } from './compactionCallFixtures';
import { restoreStorage } from './displayModeRig';
import { MODEL, removeTempDirs, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { PRICED } from './rewriteTotalsFixtures';
import { hovers, popovers } from './screens';
import { besideState, fromRequests, onSessionPage, pressNamed, TECHNICAL } from './sessionPageRig';

// Ticket #38 criteria 1, 2, 5, 6 and 7 on the session page. A compaction's call is told in the technical columns of
// the one Requests table (spec ui-declutter-and-cache-actions Behaviour 52: no separate table of re-reads), so the
// toggle "Show technical columns" is pressed first. The request after the compaction has a state of its own, so a
// call's warmth is read outside the State column. Money is the estimate at the listed price, "~$0.31". Figures are
// hand-derived in compactionCallFixtures.ts.

afterEach(async () => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** The page's markup from the Requests table on, its technical columns shown. */
const tableOf = (files: Files): Promise<string> =>
  onSessionPage(files, async (page) => {
    await pressNamed(page.root, TECHNICAL);
    return fromRequests(page.markup());
  });

const callText = async (files: Files): Promise<string> => besideState(await tableOf(files));

/** The fixtures' summarised context and summary, as the lower-case text shows them. */
const CONTEXT = /(?<![\d.,])150k\b/;
const SUMMARY = /(?<![\d.,])20k\b/;

describe('compaction call in the technical columns', () => {
  it('shows a call that started inside the window as warm', async () => {
    const text = await callText(warmSession());

    expect({ warm: text.includes('warm'), cold: text.includes('cold') }).toEqual({ warm: true, cold: false });
  });

  it('shows a call that started after the window ran out as cold', async () => {
    expect(await callText(coldSession())).toContain('cold');
  });

  // Ruling S6: the Demo's "started by you", and criterion 1's "by Claude Code".
  const starters: { trigger: CompactionNumbers['trigger']; says: string }[] = [
    { trigger: 'manual', says: 'started by you' },
    { trigger: 'auto', says: 'by claude code' },
  ];

  it.each(starters)('names who started a $trigger compaction', async ({ trigger, says }) => {
    expect(await callText(warmSession(trigger))).toContain(says);
  });

  // 150,000 and 20,000, rounded (spec ui-declutter-and-cache-actions Behaviour 2: 10,000 to 999,999 is whole K).
  it('shows the summarised context tokens and the summary tokens', async () => {
    const text = await callText(warmSession());

    expect({ context: CONTEXT.test(text), summary: SUMMARY.test(text) }).toEqual({ context: true, summary: true });
  });

  // 0.31 at the listed price (spec ui-declutter-and-cache-actions Behaviour 3).
  it('shows the estimated cost of a warm call at the listed price', async () => {
    expect(await callText(warmSession())).toContain('~$0.31');
  });

  it('shows the estimated cost of a cold call at the input price', async () => {
    expect(await callText(coldSession())).toContain('~$0.50');
  });

  it('labels the call estimated', async () => {
    expect(await callText(warmSession())).toContain('estimated');
  });

  // Spec ui-declutter-and-cache-actions Behaviour 6: "In a table at most one cell per row is a trigger: the Cost cell when
  // the table has a Cost column ... Every other cell is plain text." The call's cell is the one with its $0.50.
  it("opens no tooltip from a cold call's cell", async () => {
    const cells = [...(await tableOf(coldSession())).matchAll(/<td\b[\s\S]*?<\/td>/g)].map((m) => m[0]).filter((cell) => textOf(cell).includes('~$0.50'));

    expect({ cells: cells.length, tips: cells.flatMap(popovers), tied: cells.filter((cell) => cell.includes('aria-describedby=')) }).toEqual({ cells: 1, tips: [], tied: [] });
  });

  // The stems are those of "compacting before a break, while the cache is warm, reads the context at the cache read price".
  it('gives no advice on when to compact in any tooltip of the table', async () => {
    const tips = popovers(await tableOf(coldSession())).map((h) => h.toLowerCase());

    expect(tips.filter((h) => /\bbreak\b|\bwarm\b|\bcache\b|\bprice\b/.test(h))).toEqual([]);
  });

  // Criterion 5, Ruling S7: the note is matched by its words "call is not in the log"; a technical column may say
  // "not in the log" of a value of its own.
  it('shows the estimate in place of the note that the compaction call is not in the log', async () => {
    const table = await tableOf(warmSession());

    const places = [textOf(table), ...hovers(table).map((h) => h.toLowerCase())];
    expect({ estimate: besideState(table).includes('~$0.31'), note: places.some((p) => p.includes('call is not in the log')) }).toEqual({ estimate: true, note: false });
  });

  // The last request before the compaction has no price; the one after is priced, so the re-read's own
  // cost is a dollar figure and "no price" can come only from the call.
  it('shows the tokens and no price for a model with no price-file entry', async () => {
    const text = await callText(warmSession('manual', MODEL, PRICED));

    expect({ context: CONTEXT.test(text), summary: SUMMARY.test(text), noPrice: text.includes('no price') }).toEqual({ context: true, summary: true, noPrice: true });
  });

  // The same requests as the warm fixture, so the re-read's own measured figures are the warm page's
  // (criterion 9); "no estimate" is no money figure beyond those, and not the warm call's.
  it('says the log lacks the detail and shows no estimate for a compaction recorded without the numbers', async () => {
    const moneyIn = (s: string): string[] => s.match(/\$[\d,]+(?:\.\d+)?/g) ?? [];
    const warmFigures = new Set(moneyIn(await callText(warmSession())));
    const callEstimate = ['$0.31'];

    const text = await callText(warmSessionWithoutNumbers());

    const estimates = moneyIn(text).filter((f) => !warmFigures.has(f) || callEstimate.includes(f));
    expect({ lacks: text.includes('the log lacks the detail'), estimates }).toEqual({ lacks: true, estimates: [] });
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompactionNumbers } from '../core/transcript';
import { coldSession, warmSession } from './compactionCallFixtures';
import { compaction, HOUR, loadFixture, MODEL, oneSession, onlyId, removeTempDirs, T0, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { PRICED, requestLine } from './rewriteTotalsFixtures';
import { detailMarkup, hovers, popovers } from './screens';

// Ticket #38 criteria 1, 2, 5, 6 and 7 on the session page, through the static-markup harness. The Rewrites
// list is the markup from the heading whose text begins "rewrites" to the next heading, as
// rewritesList.test.ts slices it. Money is the estimate at the listed price, "~$0.31". Figures are hand-derived in compactionCallFixtures.ts.

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const SCREEN_NOW = T0 + HOUR;

async function pageOf(files: Files): Promise<string> {
  const loaded = await loadFixture(files);
  return detailMarkup(loaded, onlyId(loaded), SCREEN_NOW);
}

/** The markup of the Rewrites list: from its heading to the next heading. */
function rewritesMarkup(markup: string): string {
  const headings = [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)];
  const at = headings.findIndex((m) => textOf(m[2] ?? '').trim().startsWith('rewrites'));
  const start = headings[at]?.index;
  if (start === undefined) throw new Error('the page has no Rewrites heading');
  return markup.slice(start, headings[at + 1]?.index ?? markup.length);
}

const sectionText = (markup: string): string => textOf(rewritesMarkup(markup));

/** The fixtures' summarised context and summary, as the lower-case text shows them. */
const CONTEXT = /(?<![\d.,])150k\b/;
const SUMMARY = /(?<![\d.,])20k\b/;

describe('compaction call on the Rewrites list', () => {
  it('shows a call that started inside the window as warm', async () => {
    const text = sectionText(await pageOf(warmSession()));

    expect({ warm: text.includes('warm'), cold: text.includes('cold') }).toEqual({ warm: true, cold: false });
  });

  it('shows a call that started after the window ran out as cold', async () => {
    expect(sectionText(await pageOf(coldSession()))).toContain('cold');
  });

  // Ruling S6: the Demo's "started by you", and criterion 1's "by Claude Code".
  const starters: { trigger: CompactionNumbers['trigger']; says: string }[] = [
    { trigger: 'manual', says: 'started by you' },
    { trigger: 'auto', says: 'by claude code' },
  ];

  it.each(starters)('names who started a $trigger compaction', async ({ trigger, says }) => {
    expect(sectionText(await pageOf(warmSession(trigger)))).toContain(says);
  });

  // 150,000 and 20,000, rounded (spec ui-declutter-and-cache-actions Behaviour 2: 10,000 to 999,999 is whole K).
  it('shows the summarised context tokens and the summary tokens', async () => {
    const text = sectionText(await pageOf(warmSession()));

    expect({ context: CONTEXT.test(text), summary: SUMMARY.test(text) }).toEqual({ context: true, summary: true });
  });

  // 0.31 at the listed price (spec ui-declutter-and-cache-actions Behaviour 3).
  it('shows the estimated cost of a warm call at the listed price', async () => {
    expect(sectionText(await pageOf(warmSession()))).toContain('~$0.31');
  });

  it('shows the estimated cost of a cold call at the input price', async () => {
    expect(sectionText(await pageOf(coldSession()))).toContain('~$0.50');
  });

  it('labels the call estimated', async () => {
    expect(sectionText(await pageOf(warmSession()))).toContain('estimated');
  });

  // Spec ui-declutter-and-cache-actions Behaviour 6: "In a table at most one cell per row is a trigger: the Cost cell when
  // the table has a Cost column ... Every other cell is plain text." The call's cell is the one with its $0.50.
  it("opens no tooltip from a cold call's cell", async () => {
    const section = rewritesMarkup(await pageOf(coldSession()));
    const cells = [...section.matchAll(/<td\b[\s\S]*?<\/td>/g)].map((m) => m[0]).filter((cell) => textOf(cell).includes('~$0.50'));

    expect({ cells: cells.length, tips: cells.flatMap(popovers), tied: cells.filter((cell) => cell.includes('aria-describedby=')) }).toEqual({ cells: 1, tips: [], tied: [] });
  });

  // The stems are those of "compacting before a break, while the cache is warm, reads the context at the cache read price".
  it('gives no advice on when to compact in any tooltip of the list', async () => {
    const tips = popovers(rewritesMarkup(await pageOf(coldSession()))).map((h) => h.toLowerCase());

    expect(tips.filter((h) => /\bbreak\b|\bwarm\b|\bcache\b|\bprice\b/.test(h))).toEqual([]);
  });

  // Criterion 5, Ruling S7: the note is matched by the ticket's words "not in the log".
  it('shows the estimate in place of the note that the compaction call is not in the log', async () => {
    const section = rewritesMarkup(await pageOf(warmSession()));

    const places = [textOf(section), ...hovers(section).map((h) => h.toLowerCase())];
    expect({ estimate: textOf(section).includes('~$0.31'), note: places.some((p) => p.includes('not in the log')) }).toEqual({ estimate: true, note: false });
  });

  // The last request before the compaction has no price; the one after is priced, so the rewrite's own
  // extra cost is a dollar figure and "no price" can come only from the call.
  it('shows the tokens and no price for a model with no price-file entry', async () => {
    const text = sectionText(await pageOf(warmSession('manual', MODEL, PRICED)));

    expect({ context: CONTEXT.test(text), summary: SUMMARY.test(text), noPrice: text.includes('no price') }).toEqual({ context: true, summary: true, noPrice: true });
  });

  // The same requests as the warm fixture, so the rewrite's own measured figures are the warm page's
  // (criterion 9); "no estimate" is no money figure beyond those, and not the warm call's.
  it('says the log lacks the detail and shows no estimate for a compaction recorded without the numbers', async () => {
    const page = await pageOf(oneSession(requestLine('msg_1', T0, { write5m: 100_000 }, PRICED), compaction(T0 + 2 * MIN), requestLine('msg_2', T0 + 3 * MIN, { write5m: 25_000 }, PRICED)));
    const moneyIn = (s: string): string[] => s.match(/\$[\d,]+(?:\.\d+)?/g) ?? [];
    const warmFigures = new Set(moneyIn(sectionText(await pageOf(warmSession()))));
    const callEstimate = ['$0.31'];

    const text = sectionText(page);
    const estimates = moneyIn(text).filter((f) => !warmFigures.has(f) || callEstimate.includes(f));
    expect({ lacks: text.includes('the log lacks the detail'), estimates }).toEqual({ lacks: true, estimates: [] });
  });
});

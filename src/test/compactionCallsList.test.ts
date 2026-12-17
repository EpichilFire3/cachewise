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
// rewritesList.test.ts slices it. Token counts are grouped numbers; money is four decimals under a dollar
// and a range reads "<low> to <high>" (Ruling S5). Figures are hand-derived in compactionCallFixtures.ts.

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

  it('shows the summarised context tokens and the summary tokens', async () => {
    const text = sectionText(await pageOf(warmSession()));

    expect({ context: text.includes('150,000'), summary: text.includes('20,000') }).toEqual({ context: true, summary: true });
  });

  // 0.31 on an unverified entry: 0.248 to 0.3875.
  it('shows the estimated cost of a warm call as the range of its unverified price', async () => {
    expect(sectionText(await pageOf(warmSession()))).toContain('$0.2480 to $0.3875');
  });

  // 0.50 on an unverified entry: 0.40 to 0.625.
  it('shows the estimated cost of a cold call at the input price', async () => {
    expect(sectionText(await pageOf(coldSession()))).toContain('$0.4000 to $0.6250');
  });

  it('labels the call estimated', async () => {
    expect(sectionText(await pageOf(warmSession()))).toContain('estimated');
  });

  // Ruling S8: the stems of "compacting before a break, while the cache is warm, reads the context at the
  // cache read price instead".
  it("says in a cold call's hover that compacting before a break, while the cache is warm, reads the context at the cache read price", async () => {
    const tips = popovers(rewritesMarkup(await pageOf(coldSession()))).map((h) => h.toLowerCase());

    expect(tips.some((h) => h.includes('break') && h.includes('warm') && h.includes('cache read'))).toBe(true);
  });

  // Criterion 5, Ruling S7: the note is matched by the ticket's words "not in the log".
  it('shows the estimate in place of the note that the compaction call is not in the log', async () => {
    const section = rewritesMarkup(await pageOf(warmSession()));

    const places = [textOf(section), ...hovers(section).map((h) => h.toLowerCase())];
    expect({ estimate: textOf(section).includes('$0.2480 to $0.3875'), note: places.some((p) => p.includes('not in the log')) }).toEqual({ estimate: true, note: false });
  });

  // The last request before the compaction has no price; the one after is priced, so the rewrite's own
  // extra cost is a dollar figure and "no price" can come only from the call.
  it('shows the tokens and no price for a model with no price-file entry', async () => {
    const text = sectionText(await pageOf(warmSession('manual', MODEL, PRICED)));

    expect({ context: text.includes('150,000'), summary: text.includes('20,000'), noPrice: text.includes('no price') }).toEqual({ context: true, summary: true, noPrice: true });
  });

  // The same requests as the warm fixture, so the rewrite's own measured figures are the warm page's
  // (criterion 9); "no estimate" is no money figure beyond those, and neither end of the warm call's range.
  it('says the log lacks the detail and shows no estimate for a compaction recorded without the numbers', async () => {
    const page = await pageOf(oneSession(requestLine('msg_1', T0, { write5m: 100_000 }, PRICED), compaction(T0 + 2 * MIN), requestLine('msg_2', T0 + 3 * MIN, { write5m: 25_000 }, PRICED)));
    const moneyIn = (s: string): string[] => s.match(/\$[\d,]+(?:\.\d+)?/g) ?? [];
    const warmFigures = new Set(moneyIn(sectionText(await pageOf(warmSession()))));
    const callEstimate = ['$0.2480', '$0.3875'];

    const text = sectionText(page);
    const estimates = moneyIn(text).filter((f) => !warmFigures.has(f) || callEstimate.includes(f));
    expect({ lacks: text.includes('the log lacks the detail'), estimates }).toEqual({ lacks: true, estimates: [] });
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { HOUR, loadFixture, onlyId, removeTempDirs, T0, type Files } from './jsonl';
import { mixedSession, pricedRewrite, pricedSession, sessionWithRun, unpricedSession } from './pricedMixFixtures';
import { detailMarkup } from './screens';
import { topText, unlabelled } from './sessionPageRig';
import { COST_HEADING, costBeside, headingPair, said, tableHeaded, tips } from './statementText';

// Spec e2-tokens-first Behaviour 13 and 14, Failure 25 and 26 on Session detail, in the layout and number format of spec
// ui-declutter-and-cache-actions Behaviour 2, 3, 5, 6, 8, 51 and 52, through the static-markup harness. Exact figures are
// hand-derived in the fixture files and rounded here; text is lower case (statementText.ts), so "81k" is 81K.

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

async function pageOf(files: Files): Promise<string> {
  const loaded = await loadFixture(files);
  return detailMarkup(loaded, onlyId(loaded), T0 + HOUR);
}

// Spec ui-declutter-and-cache-actions Behaviour 51: "a header of four labelled values (Project, Requests, Tokens, Cost) with
// the model named once". The fixtures record no working folder, so the project reads "folder not recorded".
describe("the header of a session's page", () => {
  const headers: { what: string; files: Files; values: Record<string, string> }[] = [
    // 80,812 tokens at 0.115624.
    { what: 'one priced request', files: pricedSession, values: { project: 'folder not recorded', requests: '1', tokens: '81k', cost: '~$0.12' } },
    // e2 Behaviour 13, with the subagent run rolled in: 80,812 + 2,400 tokens at 0.130024.
    { what: 'a subagent run', files: sessionWithRun, values: { tokens: '83k', cost: '~$0.13' } },
    { what: 'nothing priced', files: unpricedSession, values: { requests: '1', tokens: '81k', cost: 'no price' } },
    // 80,812 priced tokens at 0.115624, and 19,188 with no price.
    { what: 'a request with a price and one without', files: mixedSession, values: { requests: '2', cost: '~$0.12' } },
  ];

  it.each(headers)('gives the labelled values of a session with $what', async ({ files, values }) => {
    expect(unlabelled(await pageOf(files), values)).toEqual([]);
  });

  it('names the model once', async () => {
    expect(topText(await pageOf(pricedSession)).split('sonnet')).toHaveLength(2);
  });

  const oneKind: { what: string; files: Files }[] = [
    { what: 'every request priced', files: pricedSession },
    { what: 'no request priced', files: unpricedSession },
  ];

  it.each(oneKind)('adds no tokens with no price when the session has $what', async ({ files }) => {
    expect(topText(await pageOf(files))).not.toContain('tokens with no price');
  });
});

describe("a subagent run's line", () => {
  // 2,400 tokens at 0.0144.
  it("states a subagent run's cost as a plain statement", async () => {
    expect(said(await pageOf(sessionWithRun))).toContain('2.4k tokens (~$0.01)');
  });
});

describe('requests table', () => {
  /** Its column of its own (spec ui-declutter-and-cache-actions Behaviour 52). */
  const WHY = /why re-read/;

  // Behaviour 52: "the columns Time, State, Break, Tokens, Cost and Why re-read".
  it('has the columns Time, State, Break, Tokens, Cost and Why re-read in that order', async () => {
    const { headings } = tableHeaded(await pageOf(mixedSession), WHY);

    const places = ['time', 'state', 'break', 'tokens', 'cost', 'why re-read'].map((column) => headings.findIndex((heading) => heading.startsWith(column)));
    expect({ missing: places.filter((at) => at < 0), places }).toEqual({ missing: [], places: [...places].sort((a, b) => a - b) });
  });

  it('puts the tokens heading directly before the Cost heading in the requests table', async () => {
    const pair = headingPair(tableHeaded(await pageOf(mixedSession), WHY), COST_HEADING);

    expect({ before: pair.before, api: pair.heading.includes('at api prices') }).toEqual({ before: expect.stringContaining('tokens'), api: false });
  });

  const rows: { row: string; tokens: string; cost: RegExp }[] = [
    { row: 'a priced request', tokens: '81k', cost: /^~\$0\.12/ },
    { row: 'a request with no price', tokens: '19k', cost: /^no price/ },
  ];

  it.each(rows)('gives $row its tokens cell directly before a cost cell that names no tokens', async ({ tokens, cost }) => {
    const cells = costBeside(tableHeaded(await pageOf(mixedSession), WHY), tokens);

    expect({ ...cells, counts: /\d tokens\b|\d[km]\b/.test(cells.cost) }).toEqual({ before: tokens, cost: expect.stringMatching(cost), counts: false });
  });

  it('says at API prices once, in the line about estimates, and names no price in a tooltip', async () => {
    const page = await pageOf(pricedSession);

    const text = said(page);
    expect({
      line: text.includes('costs are estimates at api prices. how costs are estimated'),
      mentions: text.split('at api prices').length - 1,
      priced: tips(page).filter((tip) => /at api prices|\bper\b/.test(tip)),
    }).toEqual({ line: true, mentions: 1, priced: [] });
  });
});

// Behaviour 51: "a lead of four labelled values (Re-reads, Costliest break, Tokens re-read, Extra cost)". Its values over many
// shapes of session are in sessionSentence.test.ts; what a compaction call cost is in compactionCallsList.test.ts.
describe('the lead', () => {
  it("gives a re-read's tokens and its extra cost, each beside its label", async () => {
    expect(unlabelled(await pageOf(pricedRewrite), { 're-reads': '1', 'tokens re-read': '100k', 'extra cost': '~$0.39' })).toEqual([]);
  });
});

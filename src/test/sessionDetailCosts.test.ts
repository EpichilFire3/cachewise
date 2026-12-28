import { afterEach, describe, expect, it, vi } from 'vitest';
import { warmSession } from './compactionCallFixtures';
import { HOUR, loadFixture, MODEL, onlyId, removeTempDirs, T0, type Files } from './jsonl';
import { mixedSession, pricedRewrite, pricedSession, sessionWithRun, unpricedSession } from './pricedMixFixtures';
import { PRICED } from './rewriteTotalsFixtures';
import { detailMarkup } from './screens';
import { COST_HEADING, costBeside, EXTRA_HEADING, headingPair, said, tableHeaded, tips } from './statementText';

// Spec e2-tokens-first Behaviour 13 to 15, Failure 25 and 26 on Session detail, in the number format of spec
// ui-declutter-and-cache-actions Behaviour 2, 3, 5, 6 and 8, through the static-markup harness. Exact figures are
// hand-derived in the fixture files and rounded here; text is lower case (statementText.ts), so "81k" is 81K.

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

async function pageOf(files: Files): Promise<string> {
  const loaded = await loadFixture(files);
  return detailMarkup(loaded, onlyId(loaded), T0 + HOUR);
}

describe('Session detail heading line', () => {
  // Behaviour 13, with the subagent run rolled in: 80,812 + 2,400 tokens at 0.130024.
  it("states the session's cost in full on its heading line", async () => {
    expect(said(await pageOf(sessionWithRun))).toContain('83k tokens (~$0.13)');
  });

  it('states a session with nothing priced as all its tokens with no price', async () => {
    expect(said(await pageOf(unpricedSession))).toMatch(/81k tokens \(no price\b[^)$]*\)/);
  });

  // Failure 26; the heading line is read as a sentence (ledger Ruling). 80,812 tokens at 0.115624, and 19,188.
  it('adds the tokens with no price after the statement of a mixed session', async () => {
    expect(said(await pageOf(mixedSession))).toContain('81k tokens (~$0.12), and 19k tokens with no price');
  });

  const oneKind: { what: string; files: Files }[] = [
    { what: 'every request priced', files: pricedSession },
    { what: 'no request priced', files: unpricedSession },
  ];

  it.each(oneKind)('adds no tokens with no price when the session has $what', async ({ files }) => {
    const text = said(await pageOf(files));

    expect({ stated: text.includes('81k tokens ('), added: text.includes('tokens with no price') }).toEqual({ stated: true, added: false });
  });
});

describe("a subagent run's line", () => {
  // 2,400 tokens at 0.0144.
  it("states a subagent run's cost as a plain statement", async () => {
    expect(said(await pageOf(sessionWithRun))).toContain('2.4k tokens (~$0.01)');
  });
});

describe('requests table', () => {
  it('puts the tokens heading directly before the Cost heading in the requests table', async () => {
    const pair = headingPair(tableHeaded(await pageOf(mixedSession), COST_HEADING), COST_HEADING);

    expect({ before: pair.before, api: pair.heading.includes('at api prices') }).toEqual({ before: expect.stringContaining('tokens'), api: false });
  });

  const rows: { row: string; tokens: string; cost: RegExp }[] = [
    { row: 'a priced request', tokens: '81k', cost: /^~\$0\.12/ },
    { row: 'a request with no price', tokens: '19k', cost: /^no price/ },
  ];

  it.each(rows)('gives $row its tokens cell directly before a cost cell that names no tokens', async ({ tokens, cost }) => {
    const cells = costBeside(tableHeaded(await pageOf(mixedSession), COST_HEADING), tokens);

    expect({ ...cells, counts: /\d tokens\b|\d[km]\b/.test(cells.cost) }).toEqual({ before: tokens, cost: expect.stringMatching(cost), counts: false });
  });

  // Behaviour 14. The log holds no request records, so the cause is the label rewritesList.test.ts proves. 0.39 extra.
  // Ticket #93 Behaviour 5: a token count is not repeated in adjacent columns, so this cell is not asked for one.
  it("gives a request's rewrite its cause, then its tokens and extra cost with more", async () => {
    const cells = tableHeaded(await pageOf(pricedRewrite), COST_HEADING).rows.flat();

    expect(cells).toContainEqual(expect.stringMatching(/cause not found: the log lacks the detail.*~\$0\.39 more/));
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

describe('Rewrites list', () => {
  it("states a rewrite's extra cost after its tokens, without more, under Extra cost", async () => {
    const table = tableHeaded(await pageOf(pricedRewrite), EXTRA_HEADING);

    expect({ before: headingPair(table, EXTRA_HEADING).before, cost: costBeside(table, '100k').cost }).toEqual({
      before: expect.stringContaining('rewritten tokens'),
      cost: '~$0.39',
    });
  });

  // Behaviour 15: 150,000 of context and 20,000 of summary at 0.31. With MODEL before it, the call has no price.
  const calls: { what: string; files: Files; statement: RegExp }[] = [
    { what: 'a priced call', files: warmSession(), statement: /170k tokens \(~\$0\.31\)/ },
    { what: 'a call with no price', files: warmSession('manual', MODEL, PRICED), statement: /170k tokens \(no price\b[^)$]*\)/ },
  ];

  it.each(calls)('prices the context and summary of a compaction call together ($what)', async ({ files, statement }) => {
    const text = said(await pageOf(files));

    expect({ statement: statement.test(text), estimated: text.includes('estimated') }).toEqual({ statement: true, estimated: true });
  });
});

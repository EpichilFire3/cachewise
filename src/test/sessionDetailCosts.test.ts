import { afterEach, describe, expect, it, vi } from 'vitest';
import { warmSession } from './compactionCallFixtures';
import { HOUR, loadFixture, MODEL, onlyId, removeTempDirs, T0, type Files } from './jsonl';
import { mixedSession, pricedRewrite, pricedSession, sessionWithRun, unpricedSession } from './pricedMixFixtures';
import { PRICED } from './rewriteTotalsFixtures';
import { detailMarkup } from './screens';
import { COST_HEADING, costBeside, EXTRA_HEADING, headingPair, said, tableHeaded, tips } from './statementText';

// Spec e2-tokens-first Behaviour 5 to 8 and 13 to 15, Failure 25 and 26 on Session detail, through the
// static-markup harness. Figures are hand-derived in the fixture files; text is lower case (statementText.ts).

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

async function pageOf(files: Files): Promise<string> {
  const loaded = await loadFixture(files);
  return detailMarkup(loaded, onlyId(loaded), T0 + HOUR);
}

describe('Session detail heading line', () => {
  // Behaviour 13, with the subagent run rolled in: 80,812 + 2,400 tokens.
  it("states the session's cost in full on its heading line", async () => {
    expect(said(await pageOf(sessionWithRun))).toContain('83,212 tokens (about $0.1040 to $0.1625 at api prices)');
  });

  it('states a session with nothing priced as all its tokens with no price', async () => {
    expect(said(await pageOf(unpricedSession))).toContain('80,812 tokens (no price for this model)');
  });

  // Failure 26; the heading line is read as a sentence (ledger Ruling).
  it('adds the tokens with no price after the statement of a mixed session', async () => {
    expect(said(await pageOf(mixedSession))).toContain('80,812 tokens (about $0.0925 to $0.1445 at api prices), and 19,188 tokens with no price');
  });

  const oneKind: { what: string; files: Files }[] = [
    { what: 'every request priced', files: pricedSession },
    { what: 'no request priced', files: unpricedSession },
  ];

  it.each(oneKind)('adds no tokens with no price when the session has $what', async ({ files }) => {
    const text = said(await pageOf(files));

    expect({ stated: text.includes('80,812 tokens ('), added: text.includes('tokens with no price') }).toEqual({ stated: true, added: false });
  });
});

describe("a subagent run's line", () => {
  it("states a subagent run's cost as a plain statement", async () => {
    expect(said(await pageOf(sessionWithRun))).toContain('2,400 tokens (about $0.0115 to $0.0180)');
  });
});

describe('requests table', () => {
  it('puts the tokens heading directly before Cost at API prices in the requests table', async () => {
    const pair = headingPair(tableHeaded(await pageOf(mixedSession), COST_HEADING), COST_HEADING);

    expect(pair).toEqual({ before: expect.stringContaining('tokens'), heading: expect.stringContaining('cost at api prices') });
  });

  const rows: { row: string; tokens: string; cost: RegExp }[] = [
    { row: 'a priced request', tokens: '80,812', cost: /^80\.8k tokens, \$0\.0925 to \$0\.1445/ },
    { row: 'a request with no price', tokens: '19,188', cost: /^19\.2k tokens, no price/ },
  ];

  it.each(rows)('gives $row its tokens cell directly before a short cost statement', async ({ tokens, cost }) => {
    const table = tableHeaded(await pageOf(mixedSession), COST_HEADING);

    expect(costBeside(table, tokens).cost).toMatch(cost);
  });

  // Behaviour 14. The log holds no request records, so the cause is the label rewritesList.test.ts proves.
  it("gives a request's rewrite its cause, then its tokens and extra cost with more", async () => {
    const cells = tableHeaded(await pageOf(pricedRewrite), COST_HEADING).rows.flat();

    expect(cells).toContainEqual(expect.stringMatching(/cause not found: the log lacks the detail.*100\.0k tokens, \$0\.3120 to \$0\.4875 more/));
  });

  it('says in a popover what the model costs at API prices', async () => {
    expect(tips(await pageOf(pricedSession))).toContainEqual(expect.stringContaining('at api prices: input $2 per 1m tokens'));
  });
});

describe('Rewrites list', () => {
  it("states a rewrite's extra cost after its tokens, without more, under Extra cost at API prices", async () => {
    const table = tableHeaded(await pageOf(pricedRewrite), EXTRA_HEADING);

    expect({ before: headingPair(table, EXTRA_HEADING).before, cost: costBeside(table, '100,000').cost }).toEqual({
      before: expect.stringContaining('rewritten tokens'),
      cost: '100.0k tokens, $0.3120 to $0.4875',
    });
  });

  // Behaviour 15: 150,000 of context and 20,000 of summary. With MODEL before it, the call has no price.
  const calls: { what: string; files: Files; statement: RegExp }[] = [
    { what: 'a priced call', files: warmSession(), statement: /170,000 tokens \(about \$0\.2480 to \$0\.3875(?: at api prices)?\)/ },
    { what: 'a call with no price', files: warmSession('manual', MODEL, PRICED), statement: /170,000 tokens \(no price for this model\)/ },
  ];

  it.each(calls)('prices the context and summary of a compaction call together ($what)', async ({ files, statement }) => {
    const text = said(await pageOf(files));

    expect({ statement: statement.test(text), estimated: text.includes('estimated') }).toEqual({ statement: true, estimated: true });
  });
});

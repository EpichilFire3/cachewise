import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RewriteCause } from '../core/rewrites';
import { fourCalls } from './compactionCallFixtures';
import { HOUR, loadFixture, removeTempDirs, T0, type Files } from './jsonl';
import { sessionWithRun, twoSessions, unpricedSession } from './pricedMixFixtures';
import { oneRewrite, threeUnpriced } from './rewriteTotalsFixtures';
import { sessionsMarkup } from './screens';
import { COST_HEADING, costBeside, costOfRow, EXTRA_HEADING, headingPair, said, tableHeaded, tips } from './statementText';

// Spec e2-tokens-first Behaviour 5 to 8, 15 and 17, Failure 25, 26 and 28 on the Sessions screen, through the
// static-markup harness. Figures are hand-derived in the fixture files; text is lower case (statementText.ts).

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await removeTempDirs();
});

async function screenOf(files: Files): Promise<string> {
  return sessionsMarkup(await loadFixture(files), T0 + 6 * HOUR);
}

describe('Sessions list', () => {
  it('puts the tokens heading directly before Cost at API prices', async () => {
    const pair = headingPair(tableHeaded(await screenOf(twoSessions), COST_HEADING), COST_HEADING);

    expect(pair).toEqual({ before: expect.stringContaining('tokens'), heading: expect.stringContaining('cost at api prices') });
  });

  it('states the priced tokens in the cost cell and all tokens in the tokens column', async () => {
    const cells = costBeside(tableHeaded(await screenOf(twoSessions), COST_HEADING), '100,000');

    expect(cells.cost).toMatch(/^80\.8k tokens, \$0\.0925 to \$0\.1445/);
  });

  const rows: { row: string; tokens: string; cost: RegExp }[] = [
    { row: 'a priced session', tokens: '19,188', cost: /^19\.2k tokens, \$0\.0947 to \$0\.1480/ },
    { row: 'the total row', tokens: '119,188', cost: /^100\.0k tokens, \$0\.1872 to \$0\.2925/ },
  ];

  // The priced session's own count is the end of the total's, so its row is the one whose cell starts with it.
  it.each(rows)('gives $row its tokens cell directly before a short cost statement', async ({ tokens, cost }) => {
    const table = tableHeaded(await screenOf(twoSessions), COST_HEADING);

    const startsWithCount = { ...table, rows: table.rows.filter((row) => row.some((cell) => cell.startsWith(tokens))) };
    expect(costBeside(startsWithCount, tokens).cost).toMatch(cost);
  });

  it('gives a session with nothing priced its token count and no price', async () => {
    const cells = costBeside(tableHeaded(await screenOf(unpricedSession), COST_HEADING), '80,812');

    expect(cells.cost).toMatch(/^80\.8k tokens, no price/);
  });
});

describe('session cost popover', () => {
  // Behaviour 17: the session's own 80,812 tokens, not the 83,212 with its run.
  it("gives the session's own tokens and cost, then its subagent runs, in the cost popover", async () => {
    const texts = tips(await screenOf(sessionWithRun));

    expect(texts).toContainEqual(expect.stringMatching(/80,812 tokens \(about \$0\.0925 to \$0\.1445\).*\b1 subagent runs?\b/));
  });

  it('says in a popover what the model costs at API prices', async () => {
    const texts = tips(await screenOf(sessionWithRun));

    expect(texts).toContainEqual(expect.stringContaining('at api prices: input $2 per 1m tokens'));
  });
});

describe('rewrites by cause', () => {
  it('heads the rewrites by cause with rewritten tokens, then Extra cost at API prices', async () => {
    const pair = headingPair(tableHeaded(await screenOf(threeUnpriced), EXTRA_HEADING), EXTRA_HEADING);

    expect(pair).toEqual({ before: expect.stringContaining('rewritten tokens'), heading: expect.stringContaining('extra cost at api prices') });
  });

  // threeUnpriced: 179,000 unknown of which 100,000 priced at 0.39 (0.312 to 0.4875); 30,000 by expiry, none priced.
  // Ticket #73, Behaviour 32 and 33: a row is labelled with the cause's plain name.
  const rows: { cause: RewriteCause; label: string; before: string; cost: string }[] = [
    { cause: 'unknown', label: 'cause not found', before: '179,000', cost: '100.0k tokens, $0.3120 to $0.4875' },
    { cause: 'expiry', label: 'cache timed out', before: '30,000', cost: '30.0k tokens, no price' },
  ];

  it.each(rows)('states the extra cost of the $cause rewrites for their priced tokens', async ({ label, before, cost }) => {
    const cells = costOfRow(tableHeaded(await screenOf(threeUnpriced), EXTRA_HEADING), label);

    expect(cells).toEqual({ before: expect.stringContaining(before), cost });
  });

  it('writes the row of a cause with no rewrite as zero tokens and a zero cost', async () => {
    const cells = costOfRow(tableHeaded(await screenOf(oneRewrite), EXTRA_HEADING), 'cache timed out');

    expect(cells.cost).toBe('0 tokens, $0.0000');
  });
});

describe('compaction calls sentence', () => {
  // fourCalls: 410,000 priced tokens of context and summary at 0.4944 to 0.7725, and 55,000 with no price.
  it('states the estimated cost of the compaction calls for the priced ones and adds the tokens with no price', async () => {
    const text = said(await screenOf(fourCalls));

    expect(text).toMatch(/\(estimated\).*410,000 tokens \(about \$0\.4944 to \$0\.7725(?: at api prices)?\), and 55,000 tokens with no price/);
  });
});

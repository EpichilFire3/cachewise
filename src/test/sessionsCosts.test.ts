import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RewriteCause } from '../core/rewrites';
import { fourCalls } from './compactionCallFixtures';
import { HOUR, loadFixture, removeTempDirs, T0, type Files } from './jsonl';
import { sessionWithRun, twoSessions, unpricedSession } from './pricedMixFixtures';
import { oneRewrite, threeUnpriced } from './rewriteTotalsFixtures';
import { sessionsMarkup } from './screens';
import { COST_HEADING, costBeside, costOfRow, headingPair, said, tableHeaded, tips } from './statementText';

// Spec e2-tokens-first Behaviour 15 and 17, Failure 25, 26 and 28 on the Sessions screen, in the number format of
// spec ui-declutter-and-cache-actions Behaviour 2, 3, 5, 6, 8 and 50, through the static-markup harness. Exact figures
// are hand-derived in the fixture files and rounded here; text is lower case (statementText.ts), so "81k" is 81K.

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
  it('puts the tokens heading directly before the Cost heading', async () => {
    const pair = headingPair(tableHeaded(await screenOf(twoSessions), COST_HEADING), COST_HEADING);

    expect({ before: pair.before, api: pair.heading.includes('at api prices') }).toEqual({ before: expect.stringContaining('tokens'), api: false });
  });

  // The mixed session: 100,000 tokens, of which 80,812 are priced at 0.115624.
  it('states the cost of the priced tokens in the cost cell and all tokens in the tokens column', async () => {
    const cells = costBeside(tableHeaded(await screenOf(twoSessions), COST_HEADING), '100k');

    expect(cells).toEqual({ before: '100k', cost: expect.stringMatching(/^~\$0\.12/) });
  });

  // 19,188 tokens at 0.118376; 119,188 tokens at 0.234.
  const rows: { row: string; tokens: string; cost: RegExp }[] = [
    { row: 'a priced session', tokens: '19k', cost: /^~\$0\.12/ },
    { row: 'the total row', tokens: '119k', cost: /^~\$0\.23/ },
  ];

  // The priced session's own count is the end of the total's, so its row is the one with a cell that is the count alone.
  it.each(rows)('gives $row its tokens cell directly before a cost cell that names no tokens', async ({ tokens, cost }) => {
    const table = tableHeaded(await screenOf(twoSessions), COST_HEADING);

    const cells = costBeside({ ...table, rows: table.rows.filter((row) => row.includes(tokens)) }, tokens);
    expect({ ...cells, counts: /\d tokens\b|\d[km]\b/.test(cells.cost) }).toEqual({ before: tokens, cost: expect.stringMatching(cost), counts: false });
  });

  it('gives a session with nothing priced its token count and no price', async () => {
    const cells = costBeside(tableHeaded(await screenOf(unpricedSession), COST_HEADING), '81k');

    expect(cells.cost).toMatch(/^no price/);
  });
});

describe('session cost popover', () => {
  // The row's tokens are the session's 80,812 and its run's 2,400, at 0.1040192 to 0.16253.
  it("gives the row's exact tokens and the range of its cost, and nothing else, in the cost popover", async () => {
    expect(tips(await screenOf(sessionWithRun))).toContain('83,212 tokens. $0.10 to $0.16.');
  });

  it('says at API prices once, in the line about estimates, and names no price in a tooltip', async () => {
    const screen = await screenOf(sessionWithRun);

    const text = said(screen);
    expect({
      line: text.includes('costs are estimates at api prices. how costs are estimated'),
      mentions: text.split('at api prices').length - 1,
      priced: tips(screen).filter((tip) => /at api prices|\bper\b/.test(tip)),
    }).toEqual({ line: true, mentions: 1, priced: [] });
  });
});

// Spec ui-declutter-and-cache-actions Behaviour 50: "Why the cache was re-read" is a table with the columns Cause, Times,
// Tokens, Cost and What to do.
describe('why the cache was re-read', () => {
  const WHAT_TO_DO = /what to do/;

  it('is a table with the columns Cause, Times, Tokens, Cost and What to do', async () => {
    const screen = await screenOf(threeUnpriced);

    expect({ named: said(screen).includes('why the cache was re-read'), headings: tableHeaded(screen, WHAT_TO_DO).headings }).toEqual({
      named: true,
      headings: ['cause', 'times', 'tokens', 'cost', 'what to do'],
    });
  });

  // threeUnpriced: 179,000 unknown of which 100,000 priced at 0.39; 30,000 by expiry, none priced.
  // Ticket #73, Behaviour 32 and 33: a row is labelled with the cause's plain name.
  const rows: { cause: RewriteCause; label: string; before: string; cost: string }[] = [
    { cause: 'unknown', label: 'cause not found', before: '179k', cost: '~$0.39' },
    { cause: 'expiry', label: 'cache timed out', before: '30k', cost: 'no price' },
  ];

  it.each(rows)('states the cost of the $cause re-reads for their priced tokens', async ({ label, before, cost }) => {
    expect(costOfRow(tableHeaded(await screenOf(threeUnpriced), WHAT_TO_DO), label)).toEqual({ before, cost });
  });

  // Behaviour 3 gives no form of its own for nothing at all: $0.00, or "<$0.01" as any cost under a cent (Ruling, #93 findings C).
  it('writes the row of a cause with no re-read as zero tokens and a zero cost', async () => {
    const cells = costOfRow(tableHeaded(await screenOf(oneRewrite), WHAT_TO_DO), 'cache timed out');

    expect(cells).toEqual({ before: '0', cost: expect.stringMatching(/^(?:~?\$0\.00|<\$0\.01)$/) });
  });
});

describe('compaction calls sentence', () => {
  // fourCalls: 410,000 priced tokens of context and summary at 0.618, and 55,000 with no price.
  it('states the estimated cost of the compaction calls for the priced ones and adds the tokens with no price', async () => {
    const text = said(await screenOf(fourCalls));

    expect(text).toMatch(/\(estimated\).*410k tokens \(~\$0\.62\), and 55k tokens with no price/);
  });
});

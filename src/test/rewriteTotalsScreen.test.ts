import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RewriteCause } from '../core/rewrites';
import { HOUR, loadFixture, removeTempDirs, T0, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { fiveCauses, noRewrites, oneRewrite, threeUnpriced } from './rewriteTotalsFixtures';
import { sessionsMarkup } from './screens';

// Spec m4 Behaviour 15 to 17, Failure 19 and 20 (totals) on the Sessions screen, through the
// static-markup harness. A totals row is a <tr> whose text begins with its cause (ledger Ruling T1);
// counts are matched as standalone numbers and tokens as grouped numbers (Ruling T2). TZ is pinned so
// no date or time in the markup depends on the machine (Ruling T7).

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await removeTempDirs();
});

// Six hours after T0: no relative time on the screen reads 3 (Ruling T7).
const SCREEN_NOW = T0 + 6 * HOUR;

const CAUSES: RewriteCause[] = ['compaction', 'expiry', 'model switch', 'early prefix change', 'unknown'];

async function screenOf(files: Files): Promise<string> {
  return sessionsMarkup(await loadFixture(files), SCREEN_NOW);
}

interface Row {
  markup: string;
  text: string;
  index: number;
}

function rowsOf(markup: string): Row[] {
  return [...markup.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => ({ markup: m[0], text: textOf(m[0]).trim(), index: m.index ?? -1 }));
}

function causeRow(markup: string, cause: RewriteCause): Row {
  const found = rowsOf(markup).find((r) => r.text.startsWith(cause));
  if (found === undefined) throw new Error(`the screen has no ${cause} row`);
  return found;
}

describe('totals table', () => {
  // fiveCauses: compaction 1 / 30,000; expiry 1 / 30,000; model switch 1 / 50,000; early prefix change
  // 1 / 100,000; unknown 2 / 179,000.
  const rows: { cause: RewriteCause; count: RegExp; tokens: string }[] = [
    { cause: 'compaction', count: /\b1\b/, tokens: '30,000' },
    { cause: 'expiry', count: /\b1\b/, tokens: '30,000' },
    { cause: 'model switch', count: /\b1\b/, tokens: '50,000' },
    { cause: 'early prefix change', count: /\b1\b/, tokens: '100,000' },
    { cause: 'unknown', count: /\b2\b/, tokens: '179,000' },
  ];

  it.each(rows)('shows the $cause row with its number and rewritten tokens', async ({ cause, count, tokens }) => {
    const text = causeRow(await screenOf(fiveCauses), cause).text.slice(cause.length);

    expect({ count: count.test(text), tokens: text.includes(tokens) }).toEqual({ count: true, tokens: true });
  });

  it('places the totals table under the session list', async () => {
    const markup = await screenOf(fiveCauses);

    const sessionRows = rowsOf(markup).filter((r) => r.text.includes('proj-'));
    if (sessionRows.length === 0) throw new Error('the screen has no session row');
    const lastSession = Math.max(...sessionRows.map((r) => r.index));
    const firstCause = Math.min(...CAUSES.map((cause) => causeRow(markup, cause).index));
    expect(firstCause).toBeGreaterThan(lastSession);
  });

  // oneRewrite has a single unknown rewrite, so these four causes have none.
  const zeroRows: { cause: RewriteCause }[] = [{ cause: 'compaction' }, { cause: 'expiry' }, { cause: 'model switch' }, { cause: 'early prefix change' }];

  it.each(zeroRows)('shows the $cause row as zeros when it has no rewrite', async ({ cause }) => {
    const text = causeRow(await screenOf(oneRewrite), cause).text.slice(cause.length);

    expect({ zero: /\b0\b/.test(text), otherDigit: /[1-9]/.test(text) }).toEqual({ zero: true, otherDigit: false });
  });

  it('links the expiry row to the Replay screen', async () => {
    expect(causeRow(await screenOf(fiveCauses), 'expiry').markup).toContain('href="#/replay"');
  });

  it('says Claude Code deletes old transcripts', async () => {
    const sentences = textOf(await screenOf(fiveCauses)).split('.');

    expect(sentences.some((s) => s.includes('claude code') && s.includes('delet') && s.includes('transcript'))).toBe(true);
  });
});

describe('no rewrites', () => {
  // Failure 19 quotes "No rewrites in these logs."
  it('says no rewrites in these logs when no loaded session has one', async () => {
    expect(textOf(await screenOf(noRewrites))).toContain('no rewrites in these logs.');
  });

  it('shows none of the five cause rows when no loaded session has a rewrite', async () => {
    const rows = rowsOf(await screenOf(noRewrites));

    expect(rows.filter((r) => CAUSES.some((cause) => r.text.startsWith(cause))).map((r) => r.text)).toEqual([]);
  });

  it('does not say no rewrites in these logs when a session has one', async () => {
    expect(textOf(await screenOf(oneRewrite))).not.toContain('no rewrites in these logs');
  });
});

describe('rewrites with no price', () => {
  // threeUnpriced: 3 rewrites with no price; no row count, token count or date reads 3, and the
  // requests with no price number 4 (Ruling T7). The note is looked for from the totals table on.
  it('says how many rewrites had no price', async () => {
    const markup = await screenOf(threeUnpriced);

    const from = markup.lastIndexOf('<table', causeRow(markup, 'compaction').index);
    const text = textOf(markup.slice(from));
    expect({ count: /\b3\b/.test(text), noPrice: text.includes('no price') }).toEqual({ count: true, noPrice: true });
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { compaction, HOUR, humanPrompt, jsonl, loadFixture, oneSession, onlyId, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';
import { detailMarkup, hovers, popovers } from './screens';
import { customTitle, metaJson, runPaths } from './titles';

// Spec m4 Behaviour 11 to 13 and Failure 18 and 20 on the session page, through the static-markup
// harness. Every request uses a model with no price-file entry, so each extra cost reads "no price".
// The Rewrites list is the markup from the heading whose text begins "rewrites" to the next heading
// (ledger Ruling 6); token counts are matched as rounded ones, "79k" being 79K in lower case (spec
// ui-declutter-and-cache-actions Behaviour 2).

afterEach(async () => {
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

const headingsOf = (markup: string): RegExpMatchArray[] => [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)];

const isRewritesHeading = (heading: RegExpMatchArray): boolean => textOf(heading[2] ?? '').trim().startsWith('rewrites');

/** The text of the Rewrites list: from its heading to the next heading. */
function rewritesSection(markup: string): string {
  const headings = headingsOf(markup);
  const at = headings.findIndex(isRewritesHeading);
  const start = headings[at]?.index;
  if (start === undefined) throw new Error('the page has no Rewrites heading');
  return textOf(markup.slice(start, headings[at + 1]?.index ?? markup.length));
}

// Three rewrites, none a cause the records could show (no request records): the session's at T0 + 1 min
// (100,000 cached, 21,000 read: 79,000), the run's at T0 + 3 min (50,000 cached, 19,000 read: 31,000)
// and the session's at T0 + 4 min (100,000 cached, 55,000 read: 45,000).
const listFixture: Files = {
  [paths.session]: jsonl(
    customTitle('Rewrite study', SESSION_ID),
    humanPrompt(T0 - SEC),
    requestLine('msg_s0', T0, { write5m: 100_000 }),
    requestLine('msg_s1', T0 + MIN, { read: 21_000, write5m: 79_000 }),
    requestLine('msg_s2', T0 + 4 * MIN, { read: 55_000, write5m: 45_000 }),
  ),
  [paths.run]: jsonl(requestLine('msg_r0', T0 + 2 * MIN, { write5m: 50_000 }), requestLine('msg_r1', T0 + 3 * MIN, { read: 19_000, write5m: 31_000 })),
  [paths.meta]: metaJson({ description: 'Index the repo', agentType: 'Explore' }),
};

/** One session, one rewrite of 79,000 tokens a minute after the first request. */
const oneRewrite: Files = oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + MIN, { read: 21_000, write5m: 79_000 }));

// Ticket #73, Behaviour 32: an unknown cause reads "Cause not found: <the reason>".
const LACKS_DETAIL = 'cause not found: the log lacks the detail';

describe('Rewrites list', () => {
  it('lists the rewrites of the session and its subagent run earliest first', async () => {
    const section = rewritesSection(await pageOf(listFixture));

    const positions = ['79k', '31k', '45k'].map((tokens) => section.indexOf(tokens));
    expect({ found: positions.every((p) => p >= 0), ordered: [...positions].sort((x, y) => x - y) }).toEqual({ found: true, ordered: positions });
  });

  // Ticket #50, Behaviour 13: the run's agent type, then its description. Whether the list, on the parent's page,
  // adds the parent in brackets is ruled in the ledger's Round 1 repairs (the finding and the spec's "under its parent" disagree).
  it('names the subagent run of a rewrite by its agent type, then its description', async () => {
    const section = rewritesSection(await pageOf(listFixture));

    const type = section.indexOf('explore');
    const description = section.indexOf('index the repo');
    expect({ type: type >= 0, description: description >= 0, typeFirst: type < description }).toEqual({ type: true, description: true, typeFirst: true });
  });

  it('shows the rewrite cause on the list row', async () => {
    expect(rewritesSection(await pageOf(oneRewrite))).toContain(LACKS_DETAIL);
  });

  it('shows the rewritten tokens and no price for a model with no price-file entry', async () => {
    const section = rewritesSection(await pageOf(oneRewrite));

    expect({ tokens: section.includes('79k'), noPrice: section.includes('no price') }).toEqual({ tokens: true, noPrice: true });
  });
});

// AC13: rewrites past the requests table's row limit. ROW_LIMIT is 200 request rows per timeline (ledger
// "Bundle, round 1"). 403 requests five seconds apart: a first write of 100,000, warm reads of the
// 100,000, and one rewrite at position 201 (0-based) reading 33,000 and writing 67,000 (67,000 rewritten
// tokens). Position 201 lies outside both the first 200 rows and the last 200, so the table hides it
// whichever end it keeps.
const PAST_LIMIT_COUNT = 403;
const PAST_LIMIT_AT = 201;
const pastLimit: Files = oneSession(
  ...Array.from({ length: PAST_LIMIT_COUNT }, (_, i) =>
    requestLine(`msg_l${i}`, T0 + i * 5 * SEC, i === 0 ? { write5m: 100_000 } : i === PAST_LIMIT_AT ? { read: 33_000, write5m: 67_000 } : { read: 100_000 }),
  ),
);

describe('Rewrites list past the row limit', () => {
  it("lists a rewrite the requests table's row limit leaves out", async () => {
    const section = rewritesSection(await pageOf(pastLimit));

    expect({ tokens: section.includes('67k'), cause: section.includes(LACKS_DETAIL) }).toEqual({ tokens: true, cause: true });
  });
});

describe('requests table', () => {
  // Behaviour 12: the cause on the rewrite's own row too, so the label shows at least twice on the page.
  it("shows the rewrite cause on the rewrite's own request row", async () => {
    const text = textOf(await pageOf(oneRewrite));

    expect(text.split(LACKS_DETAIL).length - 1).toBeGreaterThanOrEqual(2);
  });

  // Spec ui-declutter-and-cache-actions Behaviour 6: a tooltip holds the exact count behind a rounded figure and no advice.
  it('carries no word on the cause in a hover', async () => {
    const tips = popovers(await pageOf(oneRewrite)).map((h) => h.toLowerCase());

    expect({ counts: tips.some((h) => /^[\d,]+ tokens\.$/.test(h)), cause: tips.filter((h) => /cachewise|cause|\blog\b/.test(h)) }).toEqual({ counts: true, cause: [] });
  });
});

describe('no rewrites', () => {
  // Ticket #94, Behaviour 20: "A panel with nothing to show is not drawn." The page with a rewrite shows
  // that the same reader does find the panel.
  it('draws no Rewrites panel when the session has no rewrite', async () => {
    const quiet = await pageOf(oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + MIN, { read: 100_000 })));
    const rewriting = await pageOf(oneRewrite);

    const drawn = (markup: string): boolean => headingsOf(markup).some(isRewritesHeading);
    expect({ rewriting: drawn(rewriting), quiet: drawn(quiet) }).toEqual({ rewriting: true, quiet: false });
  });

  it('does not say no rewrites when the session has one', async () => {
    expect(textOf(await pageOf(oneRewrite))).not.toContain('no rewrites in this session');
  });
});

describe('compaction', () => {
  // Behaviour 13, by the stems of Ruling 2: the compaction's own call is not in the log, so not in the cost.
  it('says on the page that the compaction call is not in the log or the cost', async () => {
    const markup = await pageOf(oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), compaction(T0 + 30 * SEC), requestLine('msg_2', T0 + MIN, { write5m: 30_000 })));

    const places = [rewritesSection(markup), ...hovers(markup).map((h) => h.toLowerCase())];
    expect(places.some((p) => p.includes('compaction') && p.includes('log') && p.includes('cost'))).toBe(true);
  });
});

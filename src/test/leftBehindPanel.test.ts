import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LeftBehind, LeftBehindRow } from '../core/leftBehind';
import type { ReplayResult } from '../core/replay';
import { Replay } from '../ui/screens/Replay';
import { HOUR } from './jsonl';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said, tableHeaded } from './statementText';
import { attrOf } from './theme';
import { withBreaks } from './timeAxisRig';
import { costing, replayed, responseOf, sectionUnder, unpricedWrites } from './verdictFixtures';

// Spec ui-declutter-and-cache-actions Behaviour 63 and Failure 9: the panel "Cache left behind" of What-if. Text is
// lower case (statementText.ts).

afterEach(() => {
  vi.useRealTimers();
});

const NOTHING: LeftBehindRow = { count: 0, tokens: 0, heldMs: 0 };
const EIGHT_ENDED: LeftBehindRow = { count: 8, tokens: 1_100_000, heldMs: 8 * HOUR };

/** Eight ended sessions beside three compactions, so that the Sessions ended row and the total differ. */
const BOTH_KINDS: LeftBehind = {
  ended: EIGHT_ENDED,
  summaries: { count: 3, tokens: 540_000, heldMs: 15 * MIN },
  total: { count: 11, tokens: 1_640_000, heldMs: 8 * HOUR + 15 * MIN },
};

const SENTENCE = 'deleting the cache when a session is archived would have freed 1.1m tokens, held unused for 8 h in total.';
const NONE_YET = 'no finished session yet.';

/** The panel's markup after its heading, on a What-if screen with these left-behind figures. */
function panelOf(leftBehind: LeftBehind, history: ReplayResult = withBreaks(costing({}))): string {
  const markup = renderSeeded([[['replay'], responseOf(history, leftBehind)]], createElement(Replay), NOW);
  return sectionUnder(markup, 'cache left behind');
}

describe('the panel "Cache left behind"', () => {
  it("says what deleting the ended sessions' caches would have freed", () => {
    expect(said(panelOf(BOTH_KINDS))).toContain(SENTENCE);
  });

  it('has a table of the two kinds and their total', () => {
    const { headings, rows } = tableHeaded(panelOf(BOTH_KINDS), /^kind$/);

    expect(headings).toEqual(['kind', 'count', 'tokens left cached', 'held unused']);
    expect(rows).toEqual([
      ['sessions ended', '8', '1.1m', '8 h'],
      ['summaries', '3', '540k', '15 min'],
      [expect.stringContaining('total'), '11', '1.6m', '8 h 15 min'],
    ]);
  });

  it('says it is not on the bill', () => {
    expect(said(panelOf(BOTH_KINDS))).toContain('not on your bill: it is provider memory held for nobody.');
  });

  it('links to the flush scene', () => {
    const links = [...panelOf(BOTH_KINDS).matchAll(/<a\b[^>]*>/g)].map((m) => attrOf(m[0], 'href'));

    expect(links).toContain('#/concept/flush');
  });

  it('keeps the Summaries row when nothing was compacted', () => {
    const { rows } = tableHeaded(panelOf({ ended: EIGHT_ENDED, summaries: NOTHING, total: EIGHT_ENDED }), /^kind$/);

    expect(rows.map((row) => row.slice(0, 2))).toEqual([
      ['sessions ended', '8'],
      ['summaries', '0'],
      [expect.stringContaining('total'), '8'],
    ]);
  });

  it('draws its table for a finished session that left nothing cached', () => {
    const oneEmpty: LeftBehindRow = { count: 1, tokens: 0, heldMs: 0 };
    const panel = panelOf({ ended: oneEmpty, summaries: NOTHING, total: oneEmpty });

    expect({ line: said(panel).includes(NONE_YET), table: panel.includes('<table') }).toEqual({ line: false, table: true });
  });
});

// Failure 9: "whether or not a compaction has happened".
describe('with no finished session', () => {
  const ONE_SUMMARY: LeftBehindRow = { count: 1, tokens: 180_000, heldMs: 5 * MIN };
  const cases: { what: string; leftBehind: LeftBehind }[] = [
    { what: 'when a live session has compacted once', leftBehind: { ended: NOTHING, summaries: ONE_SUMMARY, total: ONE_SUMMARY } },
    { what: 'when nothing was compacted', leftBehind: { ended: NOTHING, summaries: NOTHING, total: NOTHING } },
  ];

  it.each(cases)('reads "No finished session yet." with no table $what', ({ leftBehind }) => {
    const panel = panelOf(leftBehind);

    expect({ line: said(panel).includes(NONE_YET), table: panel.includes('<table'), sentence: said(panel).includes('would have freed') }).toEqual({ line: true, table: false, sentence: false });
  });
});

// The threshold itself is the opening sentence's (Behaviour 55); the panel is drawn on either side of it.
describe('a history too small for a verdict', () => {
  const cases: { what: string; history: () => ReplayResult }[] = [
    { what: 'with no priced request', history: () => replayed(unpricedWrites()) },
    { what: 'with one break in one session', history: () => withBreaks(costing({}, { breaks: 1, sessions: 1 })) },
  ];

  it.each(cases)('still has the panel $what', ({ history }) => {
    expect(said(panelOf(BOTH_KINDS, history()))).toContain(SENTENCE);
  });
});

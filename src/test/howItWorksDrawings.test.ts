import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TimelineRequest } from '../core/howItWorks';
import type { Money, Window } from '../core/pricing';
import { Blocks } from '../ui/components/Blocks';
import { CostGraph } from '../ui/components/CostGraph';
import { EarlyChange } from '../ui/components/EarlyChange';
import { PrefixBlocks } from '../ui/components/PrefixBlocks';
import { RequestTimeline } from '../ui/components/RequestTimeline';
import { T0 } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { classesIn, compoundCovers, declared, elementAt, elementOf, firstOpenTag, inMedia, lastCompound, rules, rulesCovering, type El } from './theme';

// Spec Behaviour 24 (drawing 1, the prefix as the next message finds it and cold), 25 (the cost graph),
// 26 (drawing 2, the requests in order), 27 (drawing 3, an early change) and 29 (drawing 3 by keyboard,
// and with no transition under reduced motion). Each drawing is rendered from numbers alone, with no
// query client. The prices are those of Behaviour 25: $0.05 read, $1.00 written.

const money = (n: number): Money => ({ point: n, low: n, high: n });
const READ = money(0.05);
const WRITE = money(1);

function count(text: string, phrase: string): number {
  return text.toLowerCase().split(phrase).length - 1;
}

const PROBE = renderToStaticMarkup(createElement(Blocks, { kinds: ['kind-probe'] }));
const ROW = elementOf(firstOpenTag(PROBE));
const ROW_CLASSES = classesIn(PROBE).filter((c) => c !== 'kind-probe');

/** Every row of blocks in the markup, found by the element Blocks itself draws. */
function blockRows(markup: string): string[] {
  return [...markup.matchAll(/<[a-zA-Z][^>]*>/g)]
    .filter((m) => {
      const el = elementOf(m[0]);
      return el.tag === ROW.tag && ROW.classes.every((c) => el.classes.includes(c));
    })
    .map((m) => elementAt(markup, m.index ?? 0));
}

/** The blocks of a row in order, each with only the classes that give its kind. */
function blocksOf(row: string): El[] {
  return [...row.matchAll(/<[a-zA-Z][^>]*>/g)]
    .slice(1)
    .map((m) => elementOf(m[0]))
    .filter((el) => el.classes.some((c) => !ROW_CLASSES.includes(c)));
}

function kindsOf(row: string): string[] {
  return blocksOf(row).map((el) => el.classes.filter((c) => !ROW_CLASSES.includes(c)).join(' '));
}

function prefix(warmth: number): string {
  return renderToStaticMarkup(createElement(PrefixBlocks, { tokens: 100_000, isRead: true, warmth, cost: READ, coldCost: WRITE }));
}

function prefixPastWindow(): string {
  return renderToStaticMarkup(createElement(PrefixBlocks, { tokens: 100_000, isRead: false, warmth: 0, cost: WRITE, coldCost: WRITE }));
}

describe('PrefixBlocks', () => {
  it('shows the tokens and the cost on both rows', () => {
    const text = textOf(prefix(0.5));

    expect({ rows: blockRows(prefix(0.5)).length, tokens: count(text, '100,000') >= 2, read: text.includes('$0.05'), written: text.includes('$1.00') }).toEqual({
      rows: 2,
      tokens: true,
      read: true,
      written: true,
    });
  });

  it('costs $1.00 on both rows past the window', () => {
    const text = textOf(prefixPastWindow());

    expect({ written: count(text, '$1.00') >= 2, read: text.includes('$0.05') }).toEqual({ written: true, read: false });
  });

  it('marks the blocks read from cache only while the cache is warm', () => {
    expect({ warm: count(prefix(0.5), 'read from cache') > 0, past: count(prefixPastWindow(), 'read from cache') }).toEqual({ warm: true, past: 0 });
  });

  it('marks more as written again past the window than while warm', () => {
    expect(count(prefixPastWindow(), 'written again')).toBeGreaterThan(count(prefix(0.5), 'written again'));
  });

  it('draws the warm blocks apart from the cold row', () => {
    const [warm = '', cold = ''] = blockRows(prefix(0.5)).map((row) => kindsOf(row).join('|'));

    expect(warm).not.toBe(cold);
  });

  it('draws the blocks as the cold row does past the window', () => {
    const [found, cold] = blockRows(prefixPastWindow()).map(kindsOf);

    expect({ drawn: (cold ?? []).length > 0, found }).toEqual({ drawn: true, found: cold });
  });

  const HOTTEST = /--heat-4|#f6c443|rgb\(246[, ]+196[, ]+67\)/i;
  const COLDEST = /--heat-0|#2b2a6b|rgb\(43[, ]+42[, ]+107\)/i;

  it("colours the row read from cache at the heat ramp's hottest stop at warmth 1", () => {
    expect(blockRows(prefix(1))[0]).toMatch(HOTTEST);
  });

  // LPS-01 spec item 15: a block read from cache runs from the hottest stop (0 minutes away) to the
  // second-coldest (the end of the window); the coldest stop is only for blocks written again.
  it("never colours the row read from cache at the heat ramp's coldest stop at warmth 0", () => {
    expect(blockRows(prefix(0))[0]).not.toMatch(COLDEST);
  });

  // The colour is on the stylesheet rule that covers a block carrying the class written, not in the markup.
  it("colours the row written again at the heat ramp's coldest stop", () => {
    const written = [...(blockRows(prefix(0))[1] ?? '').matchAll(/<[a-zA-Z][^>]*>/g)]
      .map((m) => elementOf(m[0]))
      .filter((el) => el.classes.includes('block') && el.classes.includes('written'));
    const fills = declared(rulesCovering({ tag: written[0]?.tag ?? '', classes: ['block', 'written'], attrs: [] }), ['fill']);

    expect({ writtenBlocks: written.length > 0, coldest: fills.some((fill) => COLDEST.test(fill)) }).toEqual({ writtenBlocks: true, coldest: true });
  });

  it('keeps the cold row the same while warmth falls', () => {
    const early = blockRows(prefix(0.9));
    const late = blockRows(prefix(0.2));

    expect({ warmMoved: early[0] !== late[0], cold: late[1] }).toEqual({ warmMoved: true, cold: early[1] });
  });
});

function graph(awayMinutes: number): string {
  return renderToStaticMarkup(createElement(CostGraph, { windowMinutes: 60, read: READ, write: WRITE, tokens: 100_000, awayMinutes }));
}

describe('CostGraph', () => {
  // The marker states its price as an estimate (spec ui-declutter-and-cache-actions Behaviour 3). Both prices
  // may stand elsewhere in the graph; the one the marker reads is written more often than at the far side. A
  // dollar estimate may stand alone (Failure 4), so no token count is asked of the graph.
  const READ_COST = '~$0.05';
  const WRITE_COST = '~$1.00';
  const readRows: { away: number }[] = [{ away: 0 }, { away: 59 }, { away: 60 }];

  it.each(readRows)('reads the read price at $away minutes on the 60-minute window', ({ away }) => {
    expect(count(graph(away), READ_COST)).toBeGreaterThan(count(graph(61), READ_COST));
  });

  const writeRows: { away: number }[] = [{ away: 61 }, { away: 120 }];

  it.each(writeRows)('reads the write price at $away minutes on the 60-minute window', ({ away }) => {
    expect(count(graph(away), WRITE_COST)).toBeGreaterThan(count(graph(59), WRITE_COST));
  });

  it('moves its marker with the time away', () => {
    const numbers = (markup: string): string[] => [...markup.matchAll(/\s(?:x|x1|x2|cx|d|points|transform|style)="([^"]*)"/g)].map((m) => m[1] ?? '');

    expect(numbers(graph(20))).not.toEqual(numbers(graph(40)));
  });

  it('says output is left out', () => {
    expect(textOf(graph(0))).toMatch(/output[^.]*left out|left out[^.]*output|leaves out[^.]*output/);
  });
});

/** Requests on one window, the first at T0 and each later one after its gap in minutes. */
function requests(gaps: number[], window: Window = '1h'): TimelineRequest[] {
  return [0, ...gaps].map((_, k) => ({ ts: T0 + gaps.slice(0, k).reduce((sum, gap) => sum + gap, 0) * MIN, window }));
}

function timeline(list: TimelineRequest[], awayMinutes = 0): string {
  return renderToStaticMarkup(createElement(RequestTimeline, { requests: list, awayMinutes }));
}

/** The same requests with the one at `at` moved ten minutes earlier. */
function movedEarlier(list: TimelineRequest[], at: number): TimelineRequest[] {
  return list.map((request, k) => (k === at ? { ...request, ts: request.ts - 10 * MIN } : request));
}

describe('RequestTimeline', () => {
  it('shows a gap of 61 minutes on the 1-hour window as cold', () => {
    expect(count(timeline(requests([61])), 'cold')).toBeGreaterThan(count(timeline(requests([59])), 'cold'));
  });

  it('does not show a gap of exactly the window as cold', () => {
    expect(count(timeline(requests([60])), 'cold')).toBe(count(timeline(requests([59])), 'cold'));
  });

  it('draws a 30-minute gap apart from a 45-minute one', () => {
    expect(timeline(requests([30]))).not.toBe(timeline(requests([45])));
  });

  it('drains the last window as the time away grows', () => {
    expect(timeline(requests([30]), 10)).not.toBe(timeline(requests([30]), 40));
  });

  const pastRows: { window: Window; within: number; past: number }[] = [
    { window: '1h', within: 59, past: 61 },
    { window: '5m', within: 4, past: 6 },
  ];

  it.each(pastRows)('shows cold past the $window window after a single last request', ({ window, within, past }) => {
    expect(count(timeline(requests([], window), past), 'cold')).toBeGreaterThan(count(timeline(requests([], window), within), 'cold'));
  });

  it('keeps the oldest request when 3 requests fit', () => {
    const list = requests([30, 30]);

    expect(timeline(movedEarlier(list, 0))).not.toBe(timeline(list));
  });

  it('leaves out the oldest of 100 requests that do not fit', () => {
    const list = requests(Array.from({ length: 99 }, () => 50));

    expect(timeline(movedEarlier(list, 0))).toBe(timeline(list));
  });

  it('keeps the newest of 100 requests that do not fit', () => {
    const list = requests(Array.from({ length: 99 }, () => 30));

    expect(timeline(movedEarlier(list, 98))).not.toBe(timeline(list));
  });
});

function early(changedAt: number): string {
  return renderToStaticMarkup(createElement(EarlyChange, { tokens: 100_000, changedAt }));
}

function earlyBlocks(changedAt: number): El[] {
  return blocksOf(blockRows(early(changedAt))[0] ?? '');
}

/** The selectors with this state, named through a class of the drawing, that reach the block. */
function stateSelectors(state: RegExp, block: El | undefined): string[] {
  const own = classesIn(early(4));
  return rules
    .flatMap((rule) => rule.selectors)
    .filter((s) => state.test(s) && own.some((c) => s.includes(`.${c}`)) && block !== undefined && compoundCovers(lastCompound(s), block));
}

describe('EarlyChange', () => {
  const positions: { changedAt: number; before: number }[] = [
    { changedAt: 4, before: 3 },
    { changedAt: 6, before: 5 },
  ];

  it.each(positions)('keeps only the $before blocks before block $changedAt as they were', ({ changedAt, before }) => {
    const kinds = kindsOf(blockRows(early(changedAt))[0] ?? '');

    expect({ more: kinds.length > changedAt, kept: kinds.flatMap((kind, k) => (kind === kinds[0] ? [k + 1] : [])) }).toEqual({
      more: true,
      kept: Array.from({ length: before }, (_, k) => k + 1),
    });
  });

  const states: { what: string; state: RegExp }[] = [
    { what: 'hovered', state: /:hover/ },
    { what: 'focused', state: /:focus/ },
  ];

  it.each(states)('rewrites the changed block and every one after it when $what, and none before', ({ state }) => {
    const blocks = earlyBlocks(4);
    const kept = stateSelectors(state, blocks[0]);
    const turned = blocks.map((block) => stateSelectors(state, block).some((s) => !kept.includes(s)));

    expect({ before: turned.slice(0, 3), after: new Set(turned.slice(3)) }).toEqual({ before: [false, false, false], after: new Set([true]) });
  });

  it('can take keyboard focus', () => {
    expect(early(4)).toMatch(/\stabindex="0"|<button\b/i);
  });

  it('says it is an illustration', () => {
    expect(textOf(early(4))).toContain('illustration');
  });

  it('has no transition under reduced motion', () => {
    const block = earlyBlocks(4).at(-1);
    const reaching = rules.filter((rule) => rule.selectors.some((s) => block !== undefined && compoundCovers(lastCompound(s), block)));
    const props = ['transition', 'transition-duration', 'animation', 'animation-duration'];
    const still = (value: string): boolean => /^none$|(^|[\s,])0m?s([\s,]|$)/.test(value);
    const moving = declared(reaching.filter((rule) => !/prefers-reduced-motion/.test(rule.media ?? '')), props).filter((value) => !still(value));
    const stopped = declared(reaching.filter(inMedia(/prefers-reduced-motion\s*:\s*reduce/)), props).filter(still);

    expect({ block: block !== undefined, still: moving.length === 0 || stopped.length > 0, moving }).toMatchObject({ block: true, still: true });
  });
});

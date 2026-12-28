import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TimelineRequest } from '../core/howItWorks';
import type { Window } from '../core/pricing';
import { Blocks } from '../ui/components/Blocks';
import { EarlyChange } from '../ui/components/EarlyChange';
import { RequestTimeline } from '../ui/components/RequestTimeline';
import { T0 } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { classesIn, compoundCovers, declared, elementAt, elementOf, firstOpenTag, inMedia, lastCompound, rules, type El } from './theme';

// Spec Behaviour 26 (the requests in order), 27 (an early change) and 29 (the early change by keyboard, and with no
// transition under reduced motion): the two drawings the Guide's Advanced section holds (spec
// ui-declutter-and-cache-actions Behaviour 69). Each is rendered from numbers alone, with no query client.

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

/** Requests on one window, the first at T0 and each later one after its gap in minutes. */
function requests(gaps: number[], window: Window = '1h'): TimelineRequest[] {
  return [0, ...gaps].map((_, k) => ({ ts: T0 + gaps.slice(0, k).reduce((sum, gap) => sum + gap, 0) * MIN, window }));
}

function timeline(list: TimelineRequest[]): string {
  return renderToStaticMarkup(createElement(RequestTimeline, { requests: list }));
}

/** The same requests with the one at `at` moved ten minutes earlier. */
function movedEarlier(list: TimelineRequest[], at: number): TimelineRequest[] {
  return list.map((request, k) => (k === at ? { ...request, ts: request.ts - 10 * MIN } : request));
}

describe('RequestTimeline', () => {
  const pastRows: { window: Window; within: number; past: number }[] = [
    { window: '1h', within: 59, past: 61 },
    { window: '5m', within: 4, past: 6 },
  ];

  it.each(pastRows)('shows a gap of $past minutes on the $window window as cold', ({ window, within, past }) => {
    expect(count(timeline(requests([past], window)), 'cold')).toBeGreaterThan(count(timeline(requests([within], window)), 'cold'));
  });

  it('does not show a gap of exactly the window as cold', () => {
    expect(count(timeline(requests([60])), 'cold')).toBe(count(timeline(requests([59])), 'cold'));
  });

  it('draws a 30-minute gap apart from a 45-minute one', () => {
    expect(timeline(requests([30]))).not.toBe(timeline(requests([45])));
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

import { afterEach, describe, expect, it, vi } from 'vitest';
import { bothSheets } from './panelScreens';
import { elementAt, elementWithValues } from './theme';
import { sessionsMarkup } from './themeScreens';

// ui-revision Behaviour 10 (ticket #48): the sorted column of a table shows an arrow for its direction
// and carries aria-sort (a th with the attribute aria-sort, bundle seam; the WAI-ARIA values for a
// sorted column are ascending and descending). The Sessions table is sorted on first render (ledger
// Ruling R3-5). The arrow is an svg or img in the sorted header, an arrow character, or a rule on an
// aria-sort selector that generates content (ledger Ruling R3-7).

afterEach(() => {
  vi.useRealTimers();
});

const SORTED = ['ascending', 'descending'];

/** Up and down arrows and triangles: U+2191, U+2193, U+25B2, U+25BC, U+25B4, U+25BE. */
const ARROW = /[↑↓▲▼▴▾]/;

/** Where each header with a sorted aria-sort opens in the markup. */
function sortedHeaders(markup: string): number[] {
  return [...markup.matchAll(/<th\b[^>]*>/g)]
    .filter((m) => SORTED.includes(elementWithValues(m[0]).values?.['aria-sort'] ?? ''))
    .map((m) => m.index ?? 0);
}

describe('sorted column', () => {
  it('marks exactly one header of the Sessions table with aria-sort ascending or descending', () => {
    expect(sortedHeaders(sessionsMarkup()).length).toBe(1);
  });

  it('shows an arrow on the sorted header', () => {
    const markup = sessionsMarkup();
    const at = sortedHeaders(markup)[0];
    const header = at === undefined ? '' : elementAt(markup, at);
    const drawn = /<svg\b|<img\b/.test(header) || ARROW.test(header);
    const generated = bothSheets.some(
      (rule) =>
        rule.selectors.some((s) => s.includes('aria-sort')) &&
        rule.decls.some(([prop, value]) => prop === 'content' && !['none', 'normal', '""', "''"].includes(value.trim())),
    );

    expect({ sorted: at !== undefined, arrow: drawn || generated }).toEqual({ sorted: true, arrow: true });
  });
});

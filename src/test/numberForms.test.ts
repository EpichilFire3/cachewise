import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Money } from '../core/pricing';
import { differenceAmount, estimate, figureTip, formatCount, formatCountdown, formatDuration, formatHourMinute } from '../core/wording';

// Spec ui-declutter-and-cache-actions Behaviour 2, 3, 4 and 6 and Failure 4 (ticket #93): the one form of a token
// count, a dollar estimate, a difference, a countdown, a length and a clock time, and what a tooltip holds.

const SEC = 1_000;
const MIN = 60 * SEC;
const HOUR = 60 * MIN;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('formatCount', () => {
  // The ticket's six counts, then the first count of each form and one that rounds up into the next.
  const rows: { n: number; text: string }[] = [
    { n: 0, text: '0' },
    { n: 999, text: '999' },
    { n: 1_000, text: '1.0K' },
    { n: 3_228, text: '3.2K' },
    { n: 9_949, text: '9.9K' },
    { n: 9_999, text: '10K' },
    { n: 10_000, text: '10K' },
    { n: 423_152, text: '423K' },
    { n: 999_499, text: '999K' },
    { n: 999_999, text: '1.0M' },
    { n: 1_000_000, text: '1.0M' },
    { n: 1_823_292, text: '1.8M' },
  ];

  it.each(rows)('reads $n as $text', ({ n, text }) => {
    expect(formatCount(n)).toBe(text);
  });
});

describe('estimate', () => {
  const rows: { n: number; text: string }[] = [
    { n: 9.99, text: '~$9.99' },
    { n: 10, text: '~$10' },
  ];

  it.each(rows)('changes to whole dollars at ten, reading $n as $text', ({ n, text }) => {
    expect(estimate(n)).toBe(text);
  });
});

describe('differenceAmount', () => {
  const rows: { what: string; cost: Money; text: string }[] = [
    { what: 'a higher cost', cost: { point: 1.02, low: 0.82, high: 1.28 }, text: '~$1.02 more' },
    { what: 'a lower cost', cost: { point: -2.64, low: -3.3, high: -2.11 }, text: '~$2.64 less' },
  ];

  it.each(rows)('reads $what in prose as $text', ({ cost, text }) => {
    expect(differenceAmount({ tokens: 0, cost })).toBe(text);
  });
});

describe('formatCountdown', () => {
  const rows: { ms: number; text: string }[] = [
    { ms: 9 * SEC, text: '0:09' },
    { ms: 3 * MIN + 12 * SEC, text: '3:12' },
    { ms: HOUR - SEC, text: '59:59' },
    { ms: HOUR + 48 * MIN + 5 * SEC, text: '1:48:05' },
  ];

  it.each(rows)('reads $ms ms as $text', ({ ms, text }) => {
    expect(formatCountdown(ms)).toBe(text);
  });
});

describe('formatDuration', () => {
  // The five lengths the spec writes out.
  const rows: { ms: number; text: string }[] = [
    { ms: 45 * SEC, text: '45 s' },
    { ms: 3 * MIN, text: '3 min' },
    { ms: 4 * HOUR, text: '4 h' },
    { ms: HOUR + 48 * MIN, text: '1 h 48 min' },
    { ms: 48 * HOUR, text: '2 days' },
  ];

  it.each(rows)('reads $ms ms as $text', ({ ms, text }) => {
    expect(formatDuration(ms)).toBe(text);
  });
});

describe('formatHourMinute', () => {
  const rows: { iso: string; tz: string; text: string }[] = [
    { iso: '2026-12-27T18:42:38.000Z', tz: 'UTC', text: '18:42' },
    { iso: '2026-12-27T00:05:59.000Z', tz: 'UTC', text: '00:05' },
    { iso: '2026-12-27T18:42:38.000Z', tz: 'Asia/Kolkata', text: '00:12' },
  ];

  it.each(rows)('reads $iso in $tz as $text, on 24 hours with no seconds', ({ iso, tz, text }) => {
    vi.stubEnv('TZ', tz);

    expect(formatHourMinute(Date.parse(iso))).toBe(text);
  });
});

describe('figureTip', () => {
  const RANGED: Money = { point: 1.058, low: 0.85, high: 1.32 };
  const CONFIRMED: Money = { point: 1.058, low: 1.058, high: 1.058 };

  const rows: { what: string; tokens: number | null; cost: Money | null; isRow: boolean; tip: string }[] = [
    { what: 'the range alone for a count that is not rounded', tokens: 812, cost: RANGED, isRow: false, tip: '$0.85 to $1.32.' },
    { what: 'the range alone for dollars shown alone', tokens: null, cost: RANGED, isRow: false, tip: '$0.85 to $1.32.' },
    { what: 'the exact count alone for a rounded count with no cost', tokens: 423_152, cost: null, isRow: false, tip: '423,152 tokens.' },
    { what: "a table row's exact count, though it is not rounded, and the range", tokens: 812, cost: RANGED, isRow: true, tip: '812 tokens. $0.85 to $1.32.' },
    { what: 'nothing for an exact count at a confirmed price', tokens: 812, cost: CONFIRMED, isRow: false, tip: '' },
    { what: 'nothing for dollars shown alone at a confirmed price', tokens: null, cost: CONFIRMED, isRow: false, tip: '' },
  ];

  it.each(rows)('holds $what', ({ tokens, cost, isRow, tip }) => {
    expect(figureTip(tokens, cost, isRow)).toBe(tip);
  });
});

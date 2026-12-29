import { describe, expect, it } from 'vitest';
import type { Money } from '../core/pricing';
import { formatRange, shortDifference, usd } from '../core/wording';

// Ticket #21: a negative amount of money is written with the minus sign before the currency sign wherever money
// is formatted. The decimals are those of spec ui-declutter Behaviour 3 (ticket #93): two under $10, and a table cell's difference reads "+$1.02" or "-$2.64".

describe('usd', () => {
  const rows: { name: string; n: number; text: string }[] = [
    { name: 'a negative amount of cents with the minus first', n: -0.0111, text: '-$0.01' },
    { name: 'a negative amount of dollars with the minus first', n: -2.5, text: '-$2.50' },
    { name: 'a positive amount of cents with no sign', n: 0.0111, text: '$0.01' },
    { name: 'zero with no sign', n: 0, text: '$0.00' },
  ];

  it.each(rows)('writes $name', ({ n, text }) => {
    expect(usd(n)).toBe(text);
  });
});

describe('shortDifference', () => {
  const rows: { name: string; cost: Money; text: string }[] = [
    { name: 'a lower cost with the minus first', cost: { point: -2.64, low: -3.3, high: -2.1 }, text: '-$2.64' },
    { name: 'a higher cost with a plus', cost: { point: 1.02, low: 0.8, high: 1.3 }, text: '+$1.02' },
  ];

  it.each(rows)('writes $name', ({ cost, text }) => {
    expect(shortDifference({ cost })).toBe(text);
  });
});

describe('formatRange', () => {
  it('writes both ends of a negative range with the minus first', () => {
    const text = formatRange({ point: -0.015, low: -0.02, high: -0.01 }) ?? '';

    expect({ low: text.includes('-$0.02'), high: text.includes('-$0.01'), misplaced: text.includes('$-') }).toEqual({ low: true, high: true, misplaced: false });
  });
});

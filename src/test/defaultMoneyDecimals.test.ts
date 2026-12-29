import { describe, expect, it } from 'vitest';
import type { Money } from '../core/pricing';
import { formatRange, usd } from '../core/wording';

// Spec ui-declutter Behaviour 3 (ticket #93), which supersedes ticket #24's four decimals under a dollar: an amount
// under $10 has two decimals whatever its sign, and a range reads "<low> to <high>" with each end in that form.
// A negative amount that rounds to zero, and minus zero, are out of scope.

describe('usd', () => {
  const rows: { name: string; n: number; text: string }[] = [
    { name: 'a negative amount of 5 with two decimals', n: -5, text: '-$5.00' },
    { name: 'a negative amount under one dollar with two decimals', n: -0.5, text: '-$0.50' },
    { name: 'a positive amount of 5 with two decimals', n: 5, text: '$5.00' },
    { name: 'a positive amount under one dollar with two decimals', n: 0.5, text: '$0.50' },
    { name: 'minus one dollar with two decimals', n: -1, text: '-$1.00' },
    { name: 'one dollar with two decimals', n: 1, text: '$1.00' },
    { name: 'a negative amount just under one dollar with two decimals', n: -0.99, text: '-$0.99' },
    { name: 'a positive amount just under one dollar with two decimals', n: 0.99, text: '$0.99' },
    { name: 'zero with two decimals', n: 0, text: '$0.00' },
  ];

  it.each(rows)('writes $name', ({ n, text }) => {
    expect(usd(n)).toBe(text);
  });
});

describe('formatRange', () => {
  // Behaviour 6: a range is shown when low and high differ, so a cost whose ends are the same has none.
  const rows: { name: string; money: Money; text: string | null }[] = [
    { name: 'a range from -5 to 3 with two decimals on both ends', money: { point: -2, low: -5, high: 3 }, text: '-$5.00 to $3.00' },
    { name: 'a range from -5 to -2 with two decimals on both ends', money: { point: -3, low: -5, high: -2 }, text: '-$5.00 to -$2.00' },
    { name: 'no range for a single figure of -5', money: { point: -5, low: -5, high: -5 }, text: null },
  ];

  it.each(rows)('writes $name', ({ money, text }) => {
    expect(formatRange(money)).toBe(text);
  });
});

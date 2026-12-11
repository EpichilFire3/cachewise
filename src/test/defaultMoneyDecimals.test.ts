import { describe, expect, it } from 'vitest';
import type { Money } from '../core/pricing';
import { formatMoney, usd } from '../ui/lib/format';

// Ticket #24 (bug, no spec; the ticket body is the authority). Money formatted without a decimals
// argument takes its number of decimals from the amount's size: four decimals when its absolute value
// is under one dollar, two otherwise. -5 reads "-$5.00", -0.5 "-$0.5000", 5 "$5.00", 0.5 "$0.5000".
// A range reads "<low> to <high>" (bundle), and a range from -5 to 3 carries two decimals on both ends.
// A negative amount that rounds to zero, and minus zero, are out of scope.

describe('usd with the default decimals', () => {
  const rows: { name: string; n: number; text: string }[] = [
    { name: 'a negative amount of 5 with two decimals', n: -5, text: '-$5.00' },
    { name: 'a negative amount under one dollar with four decimals', n: -0.5, text: '-$0.5000' },
    { name: 'a positive amount of 5 with two decimals', n: 5, text: '$5.00' },
    { name: 'a positive amount under one dollar with four decimals', n: 0.5, text: '$0.5000' },
    { name: 'minus one dollar with two decimals', n: -1, text: '-$1.00' },
    { name: 'one dollar with two decimals', n: 1, text: '$1.00' },
    { name: 'a negative amount just under one dollar with four decimals', n: -0.99, text: '-$0.9900' },
    { name: 'a positive amount just under one dollar with four decimals', n: 0.99, text: '$0.9900' },
    { name: 'zero with four decimals', n: 0, text: '$0.0000' },
  ];

  it.each(rows)('writes $name', ({ n, text }) => {
    expect(usd(n)).toBe(text);
  });
});

describe('formatMoney with the default decimals', () => {
  const rows: { name: string; money: Money; text: string }[] = [
    { name: 'a range from -5 to 3 with two decimals on both ends', money: { point: -2, low: -5, high: 3 }, text: '-$5.00 to $3.00' },
    { name: 'a range from -5 to -2 with two decimals on both ends', money: { point: -3, low: -5, high: -2 }, text: '-$5.00 to -$2.00' },
    { name: 'a single figure of -5 with two decimals', money: { point: -5, low: -5, high: -5 }, text: '-$5.00' },
  ];

  it.each(rows)('writes $name', ({ money, text }) => {
    expect(formatMoney(money)).toBe(text);
  });
});

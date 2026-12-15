import { describe, expect, it } from 'vitest';
import { computeWarmth } from '../core/live';

// Spec Behaviour 11: warmth is (expiry - now) / (expiry - last request), held between 0 and 1. With a
// last request at 12:00:00 and a 5-minute window: 1 at 12:00:00, 0.5 at 12:02:30, 0 at 12:05:00 and
// later, 1 before the last request. Failure 33: an expiry not later than the last request gives 0,
// with nothing divided by zero. Timestamps are milliseconds.

const at = (clock: string): number => Date.parse(`2026-12-11T${clock}.000Z`);

describe('warmth', () => {
  const rows: { name: string; last: string; expiry: string; now: string; warmth: number }[] = [
    { name: 'at the last request', last: '12:00:00', expiry: '12:05:00', now: '12:00:00', warmth: 1 },
    { name: 'half way through a 5-minute window', last: '12:00:00', expiry: '12:05:00', now: '12:02:30', warmth: 0.5 },
    { name: 'at the expiry', last: '12:00:00', expiry: '12:05:00', now: '12:05:00', warmth: 0 },
    { name: 'four minutes after the expiry', last: '12:00:00', expiry: '12:05:00', now: '12:09:00', warmth: 0 },
    { name: 'a minute before the last request', last: '12:00:00', expiry: '12:05:00', now: '11:59:00', warmth: 1 },
    { name: 'a quarter into a 1-hour window', last: '12:00:00', expiry: '13:00:00', now: '12:15:00', warmth: 0.75 },
  ];

  it.each(rows)('is $warmth $name', ({ last, expiry, now, warmth: expected }) => {
    expect(computeWarmth(at(last), at(expiry), at(now))).toBeCloseTo(expected, 10);
  });

  const emptyWindows: { name: string; last: string; expiry: string; now: string }[] = [
    { name: 'equal to it, now at both', last: '12:00:00', expiry: '12:00:00', now: '12:00:00' },
    { name: 'equal to it, now before both', last: '12:00:00', expiry: '12:00:00', now: '11:59:00' },
    { name: 'equal to it, now after both', last: '12:00:00', expiry: '12:00:00', now: '12:01:00' },
    { name: 'earlier than it, now at the last request', last: '12:00:00', expiry: '11:55:00', now: '12:00:00' },
    { name: 'earlier than it, now between them', last: '12:00:00', expiry: '11:55:00', now: '11:57:00' },
  ];

  it.each(emptyWindows)('is 0 when the expiry is not later than the last request, $name', ({ last, expiry, now }) => {
    expect(computeWarmth(at(last), at(expiry), at(now))).toBeCloseTo(0, 10);
  });
});

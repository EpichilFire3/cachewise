import { describe, expect, it } from 'vitest';
import { NO_MONEY, type Money } from '../core/pricing';
import { costStatement, estimate, formatRange, type StatementOptions } from '../core/wording';

// Spec ui-declutter Behaviour 2, 3 and 10 and Failure 4 (ticket #93): the wording of a cost, through the shared
// functions. Every expected text is the spec's own, or its form with another figure: "423K tokens (~$1.06)" as shown,
// "423,152 tokens ($0.85 to $1.32)" in full. What follows "no price" in the brackets is not quoted.

/** The spec's cost: point 1.058, low 0.85 and high 1.32, on 423,152 tokens. */
const COST: Money = { point: 1.058, low: 0.85, high: 1.32 };
const CONFIRMED: Money = { point: 1.058, low: 1.058, high: 1.058 };
const TOKENS = 423_152;

describe('costStatement', () => {
  const forms: { what: string; cost: Money; options: StatementOptions; text: string }[] = [
    { what: 'a known cost as its point, with no range', cost: COST, options: {}, text: '423K tokens (~$1.06)' },
    { what: 'a difference', cost: COST, options: { more: true }, text: '423K tokens (~$1.06 more)' },
    { what: 'a known cost in full', cost: COST, options: { exact: true }, text: '423,152 tokens ($0.85 to $1.32)' },
    { what: 'a confirmed cost in full as its one figure', cost: CONFIRMED, options: { exact: true }, text: '423,152 tokens (~$1.06)' },
  ];

  it.each(forms)('words $what', ({ cost, options, text }) => {
    expect(costStatement(TOKENS, cost, options)).toBe(text);
  });

  const unpriced: { what: string; options: StatementOptions; text: RegExp }[] = [
    { what: 'as shown', options: {}, text: /^423K tokens \(no price[^()$]*\)$/ },
    { what: 'as a difference', options: { more: true }, text: /^423K tokens \(no price[^()$]*\)$/ },
    { what: 'in full', options: { exact: true }, text: /^423,152 tokens \(no price[^()$]*\)$/ },
  ];

  it.each(unpriced)('says no price and no dollar figure $what for a model with none', ({ options, text }) => {
    expect(costStatement(TOKENS, null, options)).toMatch(text);
  });

  // Spec e2-tokens-first Behaviour 1's penalty, its two figures in the new form.
  const COLD: Money = { point: 0.3, low: 0.24, high: 0.38 };
  const penalty: Money = { point: 0.28, low: 0.22, high: 0.35 };

  it('adds a penalty inside the brackets', () => {
    expect(costStatement(TOKENS, COLD, { penalty })).toBe('423K tokens (~$0.30, a penalty of ~$0.28)');
  });

  it('leaves a penalty out when the model has no price', () => {
    expect(costStatement(TOKENS, null, { penalty })).toMatch(/^423K tokens \(no price(?:(?!penalty)[^()$])*\)$/);
  });

  it('leaves a penalty out of a difference', () => {
    expect(costStatement(TOKENS, COLD, { penalty, more: true })).toBe('423K tokens (~$0.30 more)');
  });

  it('shows one figure in full for a cost whose two ends print the same', () => {
    expect(costStatement(TOKENS, { point: 2.002, low: 2.001, high: 2.003 }, { exact: true })).toBe('423,152 tokens (~$2.00)');
  });

  // Behaviour 2. 999,500 is the first count that rounds up to 1,000K, so it takes the next form.
  const counts: { tokens: number; text: string }[] = [
    { tokens: 812, text: '812 tokens' },
    { tokens: 999, text: '999 tokens' },
    { tokens: 1_000, text: '1.0K tokens' },
    { tokens: 3_228, text: '3.2K tokens' },
    { tokens: 9_999, text: '10K tokens' },
    { tokens: 80_812, text: '81K tokens' },
    { tokens: 999_499, text: '999K tokens' },
    { tokens: 999_500, text: '1.0M tokens' },
    { tokens: 999_999, text: '1.0M tokens' },
    { tokens: 1_000_000, text: '1.0M tokens' },
    { tokens: 2_300_000, text: '2.3M tokens' },
  ];

  it.each(counts)('rounds $tokens tokens to $text', ({ tokens, text }) => {
    expect(costStatement(tokens, CONFIRMED)).toBe(`${text} (~$1.06)`);
  });

  // Behaviour 3: under $0.01 a dollar figure reads "<$0.01", and nothing at all is under a cent.
  it('words a zero cost after its token count', () => {
    expect(costStatement(0, NO_MONEY)).toBe('0 tokens (<$0.01)');
  });
});

describe('estimate', () => {
  const rows: { name: string; n: number; text: string }[] = [
    { name: 'an amount under a cent as under a cent', n: 0.004, text: '<$0.01' },
    { name: 'a cent with two decimals', n: 0.01, text: '~$0.01' },
    { name: 'an amount under $10 with two decimals', n: 1.058, text: '~$1.06' },
    { name: 'an amount of $10 and over in whole dollars', n: 32.4, text: '~$32' },
    { name: 'an amount over a thousand dollars with a comma', n: 1_234.4, text: '~$1,234' },
  ];

  it.each(rows)('writes $name', ({ n, text }) => {
    expect(estimate(n)).toBe(text);
  });
});

describe('formatRange', () => {
  const rows: { name: string; money: Money; text: string | null }[] = [
    { name: 'no range for two ends that print the same', money: { point: 2.002, low: 2.001, high: 2.003 }, text: null },
    { name: "the spec's range with two decimals on both ends", money: COST, text: '$0.85 to $1.32' },
    { name: 'a range up to one dollar with two decimals on both ends', money: { point: 0.9, low: 0.8, high: 1 }, text: '$0.80 to $1.00' },
    { name: 'a range under a dollar with two decimals on both ends', money: { point: 0.7, low: 0.5, high: 0.99 }, text: '$0.50 to $0.99' },
    { name: 'a range over $10 in whole dollars', money: { point: 32.4, low: 25.9, high: 40.4 }, text: '$26 to $40' },
  ];

  it.each(rows)('writes $name', ({ money, text }) => {
    expect(formatRange(money)).toBe(text);
  });
});

import { describe, expect, it } from 'vitest';
import { NO_MONEY, type Money } from '../core/pricing';
import { costStatement, formatMoney, type StatementOptions } from '../core/wording';

// Spec e2-tokens-first Behaviour 1 to 4 and Failure 28: the wording of a cost, through the shared function.
// Every expected text is the spec's own, or its form with another figure.

/** $0.15 to $0.24, the cost of the spec's 80,812 tokens. */
const COST: Money = { point: 0.19, low: 0.15, high: 0.24 };

describe('costStatement', () => {
  // Behaviour 1's table, every cell.
  const forms: { form: 'full' | 'plain' | 'short'; what: string; cost: Money | null; more: boolean; text: string }[] = [
    { form: 'full', what: 'a known cost', cost: COST, more: false, text: '80,812 tokens (about $0.15 to $0.24 at API prices)' },
    { form: 'full', what: 'a difference', cost: COST, more: true, text: '80,812 tokens (about $0.15 to $0.24 more at API prices)' },
    { form: 'full', what: 'no price', cost: null, more: false, text: '80,812 tokens (no price for this model)' },
    { form: 'plain', what: 'a known cost', cost: COST, more: false, text: '80,812 tokens (about $0.15 to $0.24)' },
    { form: 'plain', what: 'a difference', cost: COST, more: true, text: '80,812 tokens (about $0.15 to $0.24 more)' },
    { form: 'plain', what: 'no price', cost: null, more: false, text: '80,812 tokens (no price for this model)' },
    { form: 'short', what: 'a known cost', cost: COST, more: false, text: '80.8k tokens, $0.15 to $0.24' },
    { form: 'short', what: 'a difference', cost: COST, more: true, text: '80.8k tokens, $0.15 to $0.24 more' },
    { form: 'short', what: 'no price', cost: null, more: false, text: '80.8k tokens, no price' },
  ];

  it.each(forms)('words the $form form with $what', ({ form, cost, more, text }) => {
    expect(costStatement(80_812, cost, { form, more, decimals: 2 })).toBe(text);
  });

  it('is plain when no form is given', () => {
    expect(costStatement(80_812, COST, { decimals: 2 })).toBe('80,812 tokens (about $0.15 to $0.24)');
  });

  // Behaviour 1's penalty example: $0.24 to $0.38, a penalty of $0.22 to $0.35.
  const COLD: Money = { point: 0.3, low: 0.24, high: 0.38 };
  const penalty: Money = { point: 0.28, low: 0.22, high: 0.35 };
  const penalties: { what: string; cost: Money | null; options: StatementOptions; text: string }[] = [
    { what: 'adds a penalty inside the brackets of the plain form', cost: COLD, options: { form: 'plain' }, text: '80,812 tokens (about $0.24 to $0.38, a penalty of $0.22 to $0.35)' },
    { what: 'adds a penalty before at API prices in the full form', cost: COLD, options: { form: 'full' }, text: '80,812 tokens (about $0.24 to $0.38, a penalty of $0.22 to $0.35, at API prices)' },
    { what: 'leaves a penalty out of the short form', cost: COLD, options: { form: 'short' }, text: '80.8k tokens, $0.24 to $0.38' },
    { what: 'leaves a penalty out when the model has no price', cost: null, options: { form: 'plain' }, text: '80,812 tokens (no price for this model)' },
    { what: 'leaves a penalty out of a difference', cost: COLD, options: { form: 'plain', more: true }, text: '80,812 tokens (about $0.24 to $0.38 more)' },
  ];

  it.each(penalties)('$what', ({ cost, options, text }) => {
    expect(costStatement(80_812, cost, { ...options, penalty, decimals: 2 })).toBe(text);
  });

  it('shows one figure in a statement whose two ends print the same', () => {
    expect(costStatement(80_812, { point: 0.01, low: 0.008, high: 0.0125 }, { decimals: 2 })).toBe('80,812 tokens (about $0.01)');
  });

  // Behaviour 4. 999,960 is 999.96 thousands, which rounds to 1000.0k.
  const counts: { tokens: number; text: string }[] = [
    { tokens: 812, text: '812 tokens' },
    { tokens: 999, text: '999 tokens' },
    { tokens: 1_000, text: '1.0k tokens' },
    { tokens: 80_812, text: '80.8k tokens' },
    { tokens: 999_940, text: '999.9k tokens' },
    { tokens: 999_960, text: '1.0M tokens' },
    { tokens: 1_000_000, text: '1.0M tokens' },
    { tokens: 2_300_000, text: '2.3M tokens' },
  ];

  it.each(counts)('shortens $tokens tokens to $text', ({ tokens, text }) => {
    expect(costStatement(tokens, null, { form: 'short' })).toBe(`${text}, no price`);
  });

  // Failure 28 quotes the cell.
  it('words a zero cost after its token count', () => {
    expect(costStatement(0, NO_MONEY, { form: 'short' })).toBe('0 tokens, $0.0000');
  });
});

describe('formatMoney', () => {
  const rows: { name: string; money: Money; decimals?: number; text: string }[] = [
    { name: 'a range that prints the same at two decimals once', money: { point: 0.01, low: 0.008, high: 0.0125 }, decimals: 2, text: '$0.01' },
    { name: 'a range that prints the same at the default decimals once', money: { point: 2.002, low: 2.001, high: 2.003 }, text: '$2.00' },
    { name: 'a range over a dollar at its larger end with two decimals on both ends', money: { point: 0.9, low: 0.72, high: 1.125 }, text: '$0.72 to $1.13' },
    { name: 'a range up to one dollar with two decimals on both ends', money: { point: 0.9, low: 0.8, high: 1 }, text: '$0.80 to $1.00' },
    { name: 'a range under a dollar with four decimals on both ends', money: { point: 0.7, low: 0.5, high: 0.99 }, text: '$0.5000 to $0.9900' },
    { name: 'both ends with the decimals the caller passes', money: { point: 0.9, low: 0.72, high: 1.125 }, decimals: 4, text: '$0.7200 to $1.1250' },
  ];

  it.each(rows)('writes $name', ({ money, decimals, text }) => {
    expect(formatMoney(money, decimals)).toBe(text);
  });
});

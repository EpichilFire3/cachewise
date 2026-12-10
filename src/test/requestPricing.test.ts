import { describe, expect, it } from 'vitest';
import { priceRequest, type ModelPrice, type Window } from '../core/pricing';
import type { RawRequest } from '../core/transcript';
import { T0 } from './jsonl';

// Spec Behaviour 10: cost = input x base + 5m writes x base x 5m mult + 1h writes x base x 1h mult
// + reads x base x read mult + output x output price. Prices are per million tokens (Ruling 2).

const NO_TOKENS: RawRequest = {
  ts: T0,
  model: 'model-p',
  input: 0,
  read: 0,
  write5m: 0,
  write1h: 0,
  writeUnsplit: 0,
  output: 0,
  stop: 'end_turn',
  segment: 0,
};

const PRICE: ModelPrice = {
  inputPerM: 3,
  outputPerM: 15,
  write5mMult: 1.25,
  write1hMult: 2,
  readMult: 0.1,
  checked: '2026-11-30',
  verified: true,
};

const M = 1_000_000;

describe('priceRequest', () => {
  const rows: { name: string; tokens: Partial<RawRequest>; window: Window; price: ModelPrice; point: number }[] = [
    { name: 'uncached input at the base input price', tokens: { input: M }, window: '1h', price: PRICE, point: 3 },
    { name: '5-minute writes at base times the 5-minute multiplier', tokens: { write5m: M }, window: '1h', price: PRICE, point: 3.75 },
    { name: '1-hour writes at base times the 1-hour multiplier', tokens: { write1h: M }, window: '1h', price: PRICE, point: 6 },
    { name: 'cache reads at base times the read multiplier', tokens: { read: M }, window: '1h', price: PRICE, point: 0.3 },
    { name: 'output at the output price', tokens: { output: M }, window: '1h', price: PRICE, point: 15 },
    {
      name: 'every token kind summed',
      tokens: { input: M, write5m: M, write1h: M, read: M, output: M },
      window: '1h',
      price: PRICE,
      point: 28.05,
    },
    { name: 'a request with no tokens', tokens: {}, window: '1h', price: PRICE, point: 0 },
    {
      name: '1-hour writes at the multiplier of its own price entry',
      tokens: { write1h: M },
      window: '1h',
      price: { ...PRICE, write1hMult: 3 },
      point: 9,
    },
    { name: 'unsplit writes in a 5-minute window at the 5-minute multiplier', tokens: { writeUnsplit: M }, window: '5m', price: PRICE, point: 3.75 },
    { name: 'unsplit writes in a 1-hour window at the 1-hour multiplier', tokens: { writeUnsplit: M }, window: '1h', price: PRICE, point: 6 },
  ];

  it.each(rows)('prices $name at the point figure', ({ tokens, window, price, point }) => {
    const money = priceRequest({ ...NO_TOKENS, ...tokens }, window, price);

    expect(money.point).toBeCloseTo(point, 9);
  });

  it('gives a verified price a point figure with equal low and high', () => {
    const money = priceRequest({ ...NO_TOKENS, input: M }, '1h', PRICE);

    expect(money).toEqual({ point: expect.closeTo(3, 9), low: expect.closeTo(3, 9), high: expect.closeTo(3, 9) });
  });

  it('gives an unverified price a band from 0.8x to 1.25x of the point figure', () => {
    const money = priceRequest({ ...NO_TOKENS, input: M }, '1h', { ...PRICE, verified: false });

    expect(money).toEqual({ point: expect.closeTo(3, 9), low: expect.closeTo(2.4, 9), high: expect.closeTo(3.75, 9) });
  });
});

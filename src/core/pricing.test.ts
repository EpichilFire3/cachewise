import { describe, expect, it } from 'vitest';
import { priceRequest, type ModelPrice } from './pricing';
import type { RawRequest } from './transcript';

const base: ModelPrice = { inputPerM: 10, outputPerM: 50, write5mMult: 1.25, write1hMult: 2, readMult: 0.1, checked: '2026-12-10', verified: true };
const req: RawRequest = { ts: 0, model: 'm', input: 1000, read: 2000, write5m: 3000, write1h: 4000, writeUnsplit: 0, output: 500, stop: 'end_turn', segment: 0 };

describe('priceRequest', () => {
  it('sums the five parts of requirement 10', () => {
    const expected = (1000 * 10 + 3000 * 10 * 1.25 + 4000 * 10 * 2 + 2000 * 10 * 0.1 + 500 * 50) / 1e6;
    expect(priceRequest(req, '5m', base).point).toBeCloseTo(expected, 10);
  });

  it('returns a point for a verified entry and a 0.8x to 1.25x band otherwise', () => {
    expect(priceRequest(req, '5m', base)).toMatchObject({ low: expect.closeTo(priceRequest(req, '5m', base).point, 10) });
    const money = priceRequest(req, '5m', { ...base, verified: false });
    expect(money.low).toBeCloseTo(money.point * 0.8, 10);
    expect(money.high).toBeCloseTo(money.point * 1.25, 10);
  });
});

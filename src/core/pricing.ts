import type { RawRequest } from './transcript';

export type Window = '5m' | '1h';

/** The token counts a price applies to: a logged request, or a replayed one. */
export type Tokens = Pick<RawRequest, 'input' | 'read' | 'write5m' | 'write1h' | 'writeUnsplit' | 'output'>;

export interface ModelPrice {
  inputPerM: number;
  outputPerM: number;
  write5mMult: number;
  write1hMult: number;
  readMult: number;
  checked: string;
  verified: boolean;
}

export type PriceFile = Record<string, ModelPrice>;

/** A model id comes from the transcript, so "constructor" or "__proto__" must not find a built-in property instead of a price. */
export const priceOf = (prices: PriceFile, model: string): ModelPrice | undefined => (Object.hasOwn(prices, model) ? prices[model] : undefined);

/** A cost as a range; low equals high for a verified price. */
export interface Money {
  point: number;
  low: number;
  high: number;
}

// An unverified price entry may be off by this much either way (spec: 0.8x to 1.25x).
const BAND_LOW = 0.8;
const BAND_HIGH = 1.25;

export const NO_MONEY: Money = { point: 0, low: 0, high: 0 };

export function priceRequest(request: Tokens, window: Window, price: ModelPrice): Money {
  const unsplitMult = window === '5m' ? price.write5mMult : price.write1hMult;
  const inputSide =
    request.input +
    request.write5m * price.write5mMult +
    request.write1h * price.write1hMult +
    request.writeUnsplit * unsplitMult +
    request.read * price.readMult;
  const point = (inputSide * price.inputPerM + request.output * price.outputPerM) / 1_000_000;
  return price.verified ? { point, low: point, high: point } : { point, low: point * BAND_LOW, high: point * BAND_HIGH };
}

export function addMoney(a: Money, b: Money): Money {
  return { point: a.point + b.point, low: a.low + b.low, high: a.high + b.high };
}

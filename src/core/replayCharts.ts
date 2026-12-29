// The request at the median prefix of a history, and what its prefix costs read and written.
import { priceOf, priceRequest, type ModelPrice, type Money, type PriceFile, type Tokens, type Window } from './pricing';

/** An away gap that ended in a human prompt; an open one is used nowhere. */
export interface ClosedAway {
  /** When the human prompt ended it. */
  end: number;
  durationMs: number;
  busy: boolean;
}

/** The request at the median prefix of the loaded history; What-if prices one return at its prefix. */
export interface MedianPrefix {
  tokens: number;
  model: string;
  price: ModelPrice;
}

export const prefixTokens = (field: 'read' | 'write5m' | 'write1h', prefix: number): Tokens => ({
  input: 0,
  read: 0,
  write5m: 0,
  write1h: 0,
  writeUnsplit: 0,
  output: 0,
  [field]: prefix,
});

/** What a prefix costs read, written on `window`, and the write less the read: the extra a cold cache costs over a warm one. */
export function priceWriteOverRead(prefix: number, window: Window, price: ModelPrice): { read: Money; write: Money; extra: Money } {
  const read = priceRequest(prefixTokens('read', prefix), window, price);
  const write = priceRequest(prefixTokens(window === '5m' ? 'write5m' : 'write1h', prefix), window, price);
  return { read, write, extra: { point: write.point - read.point, low: write.low - read.low, high: write.high - read.high } };
}

/** The request at the median prefix, which What-if and the How it works screen both start from. */
export function pickMedian<T extends { prefix: number }>(priced: T[]): T | undefined {
  return [...priced].sort((a, b) => a.prefix - b.prefix)[priced.length >> 1];
}

/** The median of the priced requests' prefixes, with the model of the request that sits there. */
export function medianOf(priced: { prefix: number; model: string }[], prices: PriceFile): MedianPrefix | null {
  const middle = pickMedian(priced);
  const price = middle && priceOf(prices, middle.model);
  return middle && price ? { tokens: middle.prefix, model: middle.model, price } : null;
}

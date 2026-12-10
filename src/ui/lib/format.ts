import type { Money, ModelPrice } from '../../core/pricing';
import type { RequestView } from '../../core/sessions';

const usd = (n: number): string => `$${n.toFixed(n < 1 ? 4 : 2)}`;

export const formatMoney = (m: Money): string => (m.low === m.high ? usd(m.point) : `${usd(m.low)} to ${usd(m.high)}`);

export const formatTime = (ts: number): string => new Date(ts).toLocaleString();

export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** The inputs of one request's cost, for its hover. */
export function requestTip(r: RequestView, price: ModelPrice | undefined): string {
  if (!price) return `${r.model} has no price-file entry, so this request is left out of totals.`;
  const t = r.tokens;
  const base = `$${price.inputPerM}/M`;
  return [
    `uncached input ${t.input} x ${base}`,
    `5-minute writes ${t.write5m} x ${base} x ${price.write5mMult}`,
    `1-hour writes ${t.write1h} x ${base} x ${price.write1hMult}`,
    t.writeUnsplit > 0 ? `writes without a TTL split ${t.writeUnsplit} priced on the ${r.window} window` : '',
    `reads ${t.read} x ${base} x ${price.readMult}`,
    `output ${t.output} x $${price.outputPerM}/M`,
    `price checked ${price.checked}, ${price.verified ? 'verified' : 'unverified: shown as a band, 0.8x to 1.25x'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

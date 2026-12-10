import type { Money, ModelPrice } from '../../core/pricing';
import type { CostInputs, RequestView } from '../../core/sessions';

export const usd = (n: number): string => `$${n.toFixed(n < 1 ? 4 : 2)}`;

export const formatMoney = (m: Money): string => (m.low === m.high ? usd(m.point) : `${usd(m.low)} to ${usd(m.high)}`);

export const formatTime = (ts: number): string => new Date(ts).toLocaleString();

export const formatClock = (ts: number): string => new Date(ts).toLocaleTimeString();

/** A wake cost to the cent: the card is read at a glance, and the hover carries the inputs. */
export function formatWake(m: Money): string {
  const cents = (n: number): string => `$${n.toFixed(2)}`;
  return m.low === m.high ? cents(m.point) : `${cents(m.low)} to ${cents(m.high)}`;
}

/** Minutes and seconds, as a countdown reads. */
export function formatCountdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const checkedLine = (price: ModelPrice): string =>
  `price checked ${price.checked}, ${price.verified ? 'verified' : 'unverified: shown as a band, 0.8x to 1.25x'}`;

/** One model's prices and multipliers, for a hover. */
export const priceTip = (model: string, p: ModelPrice): string =>
  `${model}: input $${p.inputPerM}/M, output $${p.outputPerM}/M, 5-minute writes x${p.write5mMult}, 1-hour writes x${p.write1hMult}, reads x${p.readMult}, ${checkedLine(p)}`;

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
    checkedLine(price),
  ]
    .filter(Boolean)
    .join('\n');
}

/** The inputs of a summed cost, for its hover: requests priced, token totals, and the prices and multipliers used. */
export function costTip(what: string, inputs: CostInputs): string {
  const t = inputs.tokens;
  const models = Object.entries(inputs.prices).map(([model, p]) => priceTip(model, p));
  return [
    what,
    `${inputs.priced} priced requests${inputs.unpriced > 0 ? `, ${inputs.unpriced} with no price left out` : ''}`,
    `tokens: uncached input ${t.input}, 5-minute writes ${t.write5m}, 1-hour writes ${t.write1h}, writes without a TTL split ${t.writeUnsplit}, reads ${t.read}, output ${t.output}`,
    ...models,
  ].join('\n');
}

/** The models in these requests that have no price-file entry, for the "no price" hover. */
export function unpricedTip(requests: RequestView[]): string {
  const models = [...new Set(requests.filter((r) => !r.cost).map((r) => r.model))];
  return `requests whose model has no price-file entry, left out of the cost: ${models.join(', ')}`;
}

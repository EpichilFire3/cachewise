import { MINUTE } from '../../core/keepWarm';
import type { Money, ModelPrice, Tokens } from '../../core/pricing';
import type { CostInputs, ForkSource, RequestView, RunTask } from '../../core/sessions';
import { formatMoney, sessionName, type Named } from '../../core/wording';

// The words both channels share live in core, where the server reads them too; the screens and their tests still import them from here.
export { formatDayTime, formatMoney, formatTime, noticeText, sessionName, usd } from '../../core/wording';

export const formatClock = (ts: number): string => new Date(ts).toLocaleTimeString();

/** A token count to read at a glance, with the unit: 100,503 tokens. */
export const formatTokens = (n: number): string => `${n.toLocaleString('en-US')} tokens`;

/** A token count in millions or thousands, for a line that has little room: 2.3M tokens. */
export function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M tokens`;
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k tokens` : formatTokens(n);
}

/** What the prefix token count on the How it works screen is, for its hover. */
export const PREFIX_TIP = "the request's prefix: its uncached input, cache reads and cache writes added up; output tokens are not part of it";

/** The inputs of one prefix price, for its hover: the tokens, how they are priced, and the prices behind it. */
export const prefixCostTip = (tokens: number, isRead: boolean, cost: Money, inputs: string): string =>
  `${formatTokens(tokens)} ${isRead ? 'read from cache' : 'written again'}: ${formatMoney(cost)}\n${inputs}`;

/** The four kinds a token count is made of, for its hover. */
export function tokensTip(t: Tokens): string {
  const count = (n: number): string => n.toLocaleString('en-US');
  return `uncached input ${count(t.input)}, cache reads ${count(t.read)}, cache writes ${count(t.write5m + t.write1h + t.writeUnsplit)}, output ${count(t.output)}`;
}

/** What a fork's name hover adds to the session's id: where it was copied from, named as every session is (Behaviour 13, Failure 36). */
export const forkTip = (fork: ForkSource | null): string =>
  fork ? `, forked from ${fork.session ? sessionName(fork.session) : 'a session no longer in the log folder'}` : '';

/** A subagent run by its task and agent type, else by its session's name. */
export function runName(task: RunTask | null, session: Named): string {
  if (!task) return `subagent of ${sessionName(session)}`;
  return task.agentType ? `${task.description} (${task.agentType})` : task.description;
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

/** A length of time given in minutes, as formatDuration reads it. */
export const formatMinutes = (m: number): string => formatDuration(m * MINUTE);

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

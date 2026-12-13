import { MINUTE } from '../../core/keepWarm';
import type { Notice } from '../../core/live';
import type { Money, ModelPrice, Tokens } from '../../core/pricing';
import type { CostInputs, ForkSource, RequestView, RunTask } from '../../core/sessions';

/** Four decimals under a dollar, two above, unless the caller picks: a wake cost on the card is read at a glance, to the cent. */
export const usd = (n: number, decimals = Math.abs(n) < 1 ? 4 : 2): string => `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(decimals)}`;

export const formatMoney = (m: Money, decimals?: number): string =>
  m.low === m.high ? usd(m.point, decimals) : `${usd(m.low, decimals)} to ${usd(m.high, decimals)}`;

export const formatTime = (ts: number): string => new Date(ts).toLocaleString();

export const formatClock = (ts: number): string => new Date(ts).toLocaleTimeString();

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Weekday, day, month and 24-hour time in the browser's time zone, as "cold since" reads: Thu 11 Dec 14:05. */
export function formatDayTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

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

interface Named {
  title: string | null;
  project: string;
  startTs: number | null;
}

/** A session by its title, else its project and start time, else its project alone (Behaviour 52); the id belongs in a hover. */
export const sessionName = (s: Named): string => s.title ?? (s.startTs === null ? s.project : `${s.project} ${formatTime(s.startTs)}`);

/** The words of a fired notify, the same on both channels: the session's name, the time left before cold, and the wake costs (Behaviour 17). */
export function noticeText(notice: Notice): { title: string; body: string } {
  const left = notice.expiresAt - notice.at;
  const warmth = left > 0 ? `${Math.ceil(left / MINUTE)} min left before cold` : `cold since ${formatDayTime(notice.expiresAt)}`;
  const wake = notice.wake ? `wake now ${formatMoney(notice.wake.now, 2)}, after expiry ${formatMoney(notice.wake.cold, 2)}` : 'no price for this model';
  return { title: sessionName(notice), body: `${warmth}\n${wake}` };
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

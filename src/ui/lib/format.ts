import type { CompactionCall } from '../../core/compactionCalls';
import { MINUTE } from '../../core/keepWarm';
import type { Money, ModelPrice, Tokens } from '../../core/pricing';
import type { AlsoChanged, Rewrite, RewriteCause } from '../../core/rewrites';
import type { CostInputs, ForkSource, RequestView } from '../../core/sessions';
import type { Zone, ZoneAction } from '../../core/replayCharts';
import { NO_FOLDER_TIP } from '../../core/projects';
import { formatMoney, formatTokens, perMillion, sessionName, shortDifference, usd, writtenTokens, type Difference, type Priced } from '../../core/wording';

// These words live in core/wording, shared with the server's rewrite alert; the screens and their tests import them from here.
export { causeLabel, formatCountdown, formatTokens, runName } from '../../core/wording';

export const formatClock = (ts: number): string => new Date(ts).toLocaleTimeString();

/** What the prefix token count on the How it works screen is, for its hover. */
export const PREFIX_TIP = "the request's prefix: its uncached input, cache reads and cache writes added up; output tokens are not part of it";

/** The inputs of one prefix price, for its hover: the tokens, how they are priced, and the prices behind it. */
export const prefixCostTip = (tokens: number, isRead: boolean, cost: Money, inputs: string): string =>
  `${formatTokens(tokens)} ${isRead ? 'read from cache' : 'written again'}: ${formatMoney(cost)}\n${inputs}`;

/** One side of a difference, for its popover: the tokens it wrote to the cache beside its total cost (all of it, not only the writes). */
export const sideTip = (label: string, row: Priced | undefined): string => `${label}: ${formatTokens(row ? writtenTokens(row.inputs) : 0)} written, ${usd(row?.total.point ?? 0)}`;

/** The working of a difference from actual wherever one is worded: both sides' point figures, how the range is made, and the inputs of the choice's total. */
export const differenceTip = (label: string, row: Priced, actual: Priced | undefined, diff: Difference): string =>
  costTip(
    `${label} against what you did: ${shortDifference(diff)}\n${sideTip(label, row)}; ${sideTip('actual', actual)}; point figures\nthe dollar range is the difference of the two totals' low ends and of their high ends`,
    row.inputs,
  );

/** The four kinds a token count is made of, for its hover. */
export function tokensTip(t: Tokens): string {
  const count = (n: number): string => n.toLocaleString('en-US');
  return `uncached input ${count(t.input)}, cache reads ${count(t.read)}, cache writes ${count(t.write5m + t.write1h + t.writeUnsplit)}, output ${count(t.output)}`;
}

/** What a fork's name hover says: where it was copied from, named as every session is (Behaviour 13, Failure 36). */
export const forkTip = (fork: ForkSource | null): string =>
  fork ? `forked from ${fork.session ? sessionName(fork.session) : 'a session no longer in the log folder'}` : '';

/** A project name's hover: the full working folder, or that the log records none (Behaviour 11, Failure 32). */
export const projectTip = (project: { projectPath: string | null }): string => project.projectPath ?? NO_FOLDER_TIP;

/** A session name's hover: the project's folder when the name carries the project (no title), then where a fork came from; empty when neither applies. */
export const nameTip = (s: { title: string | null; projectPath: string | null; forkedFrom: ForkSource | null }): string =>
  [s.title === null ? projectTip(s) : '', forkTip(s.forkedFrom)].filter(Boolean).join(', ');

export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** A whole number of minutes in words, in the singular at one: 1 minute, 10 minutes. */
export const formatMinuteCount = (m: number): string => `${m} ${m === 1 ? 'minute' : 'minutes'}`;

/** The end of a stretch of gap lengths in words: 13.5 minutes, 1 minute, 1 hour, 8 hours, and over an hour as elsewhere, 1 h 48 min. */
export function formatEdge(minutes: number): string {
  if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}`;
  if (minutes > 60 && Number.isInteger(minutes)) return formatDuration(minutes * MINUTE);
  if (minutes > 60) return `${Math.floor(minutes / 60)} h ${Number((minutes % 60).toFixed(1))} min`;
  const shown = Number(minutes.toFixed(1));
  return `${shown} ${shown === 1 ? 'minute' : 'minutes'}`;
}

/** What each zone of the replay says to do, in full and in the few letters that fit a zone's width. */
export const ZONE_NAMES: Record<ZoneAction, string> = {
  nothing: 'Do nothing, it is still warm',
  cold: 'Let it go cold',
  oneHour: 'Be on the 1-hour window',
  pings: 'Pings (cachewise sends none)',
};
export const ZONE_SHORT: Record<ZoneAction, string> = { nothing: 'Do nothing', cold: 'Let it go cold', oneHour: '1-hour window', pings: 'Pings' };

/** The lengths a zone holds: its last length is in it and its first is not. */
export const zoneRange = (z: Pick<Zone, 'fromMin' | 'toMin'>): string =>
  z.fromMin === 0 ? `up to ${formatEdge(z.toMin)}` : `over ${formatEdge(z.fromMin)}, up to ${formatEdge(z.toMin)}`;

/** A length of time given in minutes, as formatDuration reads it. */
export const formatMinutes = (m: number): string => formatDuration(m * MINUTE);

const checkedLine = (price: ModelPrice): string =>
  `price checked ${price.checked}, ${price.verified ? 'verified' : 'unverified: shown as a band, 0.8x to 1.25x'}`;

/** One model's prices and multipliers, for a hover. */
export const priceTip = (model: string, p: ModelPrice): string =>
  `${model} at API prices: input ${perMillion(p.inputPerM)}, output ${perMillion(p.outputPerM)}, 5-minute writes x${p.write5mMult}, 1-hour writes x${p.write1hMult}, reads x${p.readMult}, ${checkedLine(p)}`;

/** The inputs of one request's cost, for its hover. */
export function requestTip(r: RequestView, price: ModelPrice | undefined): string {
  if (!price) return `${r.model} has no price-file entry, so this request is left out of totals.`;
  const t = r.tokens;
  const base = perMillion(price.inputPerM);
  return [
    `uncached input ${t.input} x ${base}`,
    `5-minute writes ${t.write5m} x ${base} x ${price.write5mMult}`,
    `1-hour writes ${t.write1h} x ${base} x ${price.write1hMult}`,
    t.writeUnsplit > 0 ? `writes without a TTL split ${t.writeUnsplit} priced on the ${r.window} window` : '',
    `reads ${t.read} x ${base} x ${price.readMult}`,
    `output ${t.output} x ${perMillion(price.outputPerM)}`,
    checkedLine(price),
  ]
    .filter(Boolean)
    .join('\n');
}

/** The inputs of a summed cost, for its hover: requests priced, token totals, and the prices and multipliers used. */
export function costTip(what: string, inputs: CostInputs): string {
  const t = inputs.pricedTokens;
  const models = Object.entries(inputs.prices).map(([model, p]) => priceTip(model, p));
  return [
    what,
    `${inputs.priced} priced requests${inputs.unpriced > 0 ? `, ${inputs.unpriced} with no price left out` : ''}`,
    `priced tokens: uncached input ${t.input}, 5-minute writes ${t.write5m}, 1-hour writes ${t.write1h}, writes without a TTL split ${t.writeUnsplit}, reads ${t.read}, output ${t.output}`,
    ...models,
  ].join('\n');
}

/** The models in these requests that have no price-file entry, for the "no price" hover. */
export function unpricedTip(requests: RequestView[]): string {
  const models = [...new Set(requests.filter((r) => !r.cost).map((r) => r.model))];
  return `requests whose model has no price-file entry, left out of the cost: ${models.join(', ')}`;
}

const ALSO_WORDS: Record<AlsoChanged, string> = {
  expiry: 'the cache had also expired',
  'model switch': 'the model also changed',
  tools: 'the tools also changed',
  'system prompt': 'the system prompt also changed',
  'earlier messages': 'an earlier message also changed',
  settings: 'a setting also changed',
};

const REMEDY: Record<Exclude<RewriteCause, 'unknown'>, string> = {
  compaction: 'A compaction always rewrites the cache, because its summary is a new prefix; the rewrite cannot be avoided, and fewer compactions mean fewer of them.',
  expiry: 'Come back inside the cache window, or use the 1-hour window where your plan allows it.',
  'model switch': 'Stay on one model within a conversation; each model keeps a cache of its own.',
  'early prefix change': 'Keep the tools, the system prompt, the settings and earlier messages as they are during a session; change them between sessions.',
};

/** What both exposure figures on Live qualify themselves with: a model switch or a tools change only costs when it rewrites the cache. */
export const EXPOSURE_NOTE = 'holds only if the change rewrites the cache; adding deferred MCP tools does not';

/** What a compaction rewrite says wherever it is shown, alone or counted in a total (Behaviour 13). */
export const COMPACTION_NOTE = "the compaction's own call is not in the log, so not in the cost; each row stands for the first request after a compaction";

/** What a rewrite cause's hover says: who found it, what else changed, and what can be done about it (Behaviour 9). */
export function rewriteTip(r: Rewrite): string {
  const lines = [r.isRecorded ? 'Claude Code recorded this cause.' : 'cachewise worked this cause out.'];
  if (r.also.length > 0) lines.push(`Also: ${r.also.map((a) => ALSO_WORDS[a]).join('; ')}.`);
  if (r.cause !== 'unknown') lines.push(REMEDY[r.cause]);
  else if (r.isDetailMissing) lines.push('A request record is missing, so a change could not be seen. Newer Claude Code versions write them.');
  else lines.push('Both request records show no change, so there is nothing to change on your side.');
  return lines.join('\n');
}

/** The inputs of a rewrite's extra cost, for its hover. */
export function rewriteCostTip(r: Rewrite, price: ModelPrice | undefined): string {
  if (!price) return "this request's model has no price-file entry, so there is no extra cost to show";
  return `${formatTokens(r.tokens)} rewritten, priced at the cache write price less the cache read price (reads x${price.readMult} of ${perMillion(price.inputPerM)})\n${checkedLine(price)}`;
}

/** The inputs of a compaction call's estimate, for its hover; a cold one says what compacting while warm would have done. */
export function compactionCallTip(call: CompactionCall, price: ModelPrice | undefined): string {
  const estimated = "estimated: the log records the compaction call's sizes and not its usage, so it is not in the measured cost or any total";
  if (!price) return `${estimated}\n${call.model} has no price-file entry, so there is no cost to show`;
  return [
    estimated,
    call.isWarm
      ? `ran warm, inside the window of the last request before it: ${formatTokens(call.cachedTokens)} read from cache, reads x${price.readMult} of ${perMillion(price.inputPerM)}`
      : 'ran cold, after the window of the last request before it had run out',
    `${formatTokens(call.contextTokens - call.cachedTokens)} at the input price ${perMillion(price.inputPerM)}`,
    `${formatTokens(call.summaryTokens)} summary at the output price ${perMillion(price.outputPerM)}`,
    call.isWarm ? '' : 'Compacting before a break, while the cache is warm, reads the context at the cache read price instead.',
    checkedLine(price),
  ]
    .filter(Boolean)
    .join('\n');
}

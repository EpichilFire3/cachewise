// Pure: the words and numbers both the interface and the server show, so the Windows notification and the browser one read the same (Behaviour 17).
import { MINUTE } from './keepWarm';
import type { Notice } from './live';
import { NO_MONEY, type Money, type Window } from './pricing';
import type { AlertRewrite, Rewrite, RewriteCause } from './rewrites';
import { tokenTotal, type CostInputs, type RunTask, type TimelineView } from './sessions';

/** The unit a count is rounded to from here on: under 1,000 it is printed exactly. */
const ROUNDED_FROM = 1_000;

/** A count with every digit: 423,152. */
export const exactCount = (n: number): string => n.toLocaleString('en-US');

/** A count to read at a glance: 999, 3.2K, 423K, 1.8M. A count that rounds up into the next form takes that form: 9,999 reads 10K and 999,999 reads 1.0M. */
export function formatCount(n: number): string {
  if (n < ROUNDED_FROM) return String(n);
  const tenths = (n / 1_000).toFixed(1);
  if (Number(tenths) < 10) return `${tenths}K`;
  const thousands = Math.round(n / 1_000);
  return thousands < 1_000 ? `${thousands}K` : `${(n / 1_000_000).toFixed(1)}M`;
}

/** A token count with its unit, as prose reads it: 423K tokens. */
export const formatTokens = (n: number): string => `${formatCount(n)} tokens`;

export const exactTokens = (n: number): string => `${exactCount(n)} tokens`;

/** Dollars with no tilde: under a cent `<$0.01`, two decimals under $10, whole dollars with thousands commas from there on. Nothing at all is $0.00. */
export function usd(n: number): string {
  const size = Math.abs(n);
  if (size === 0) return '$0.00';
  if (size < 0.01) return '<$0.01';
  const cents = size.toFixed(2);
  return `${n < 0 ? '-' : ''}$${Number(cents) < 10 ? cents : Math.round(size).toLocaleString('en-US')}`;
}

/** A dollar figure as shown: the cost at the listed price, marked as an estimate. */
export function estimate(n: number): string {
  return Math.abs(n) < 0.01 ? '<$0.01' : `~${usd(n)}`;
}

/** The dollar range of a cost, or null when both ends print the same, as they do for a confirmed price. */
export function formatRange({ low, high }: Money): string | null {
  const [from, to] = [usd(low), usd(high)];
  return from === to ? null : `${from} to ${to}`;
}

/** A cost printed in full, as Accessible mode reads it: the range, or the one estimate. */
export const fullDollars = (cost: Money): string => formatRange(cost) ?? estimate(cost.point);

/** A tooltip's whole text: the exact count of a rounded figure and the cost's range; empty when there is neither. `isRow`: a table's cost cell holds its row's count whatever its size. */
export function figureTip(tokens: number | null, cost: Money | null, isRow = false): string {
  const count = tokens !== null && (isRow || tokens >= ROUNDED_FROM) ? `${exactTokens(tokens)}.` : '';
  const range = cost && formatRange(cost);
  return [count, range ? `${range}.` : ''].filter(Boolean).join(' ');
}

/** A count with its noun, in the singular at one: 1 break, 3 breaks. */
export const countOf = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

export interface StatementOptions {
  /** The figure is a difference between two prices. */
  more?: boolean;
  /** Added inside the brackets; a null cost and `more` ignore it. */
  penalty?: Money;
  /** Accessible mode's form: every digit of the count, and the range of the dollars. */
  exact?: boolean;
}

/**
 * A cost worded as the tokens it prices and then the dollars: "423K tokens (~$1.06)". The tokens are exactly what the cost prices,
 * and the statement holds no verb: the sentence around it supplies one. `cost` null: the model has no price.
 */
export function costStatement(tokens: number, cost: Money | null, { more = false, penalty, exact = false }: StatementOptions = {}): string {
  const count = exact ? exactTokens(tokens) : formatTokens(tokens);
  if (!cost) return `${count} (no price for this model)`;
  const dollars = (m: Money): string => (exact ? fullDollars(m) : estimate(m.point));
  const extra = !more && penalty ? `, a penalty of ${dollars(penalty)}` : '';
  return `${count} (${dollars(cost)}${more ? ' more' : ''}${extra})`;
}

/** A summed cost with all the tokens summed beside the priced ones, which are what the dollars price; they differ by the requests with no price (Behaviour 5). */
export interface CostTotal {
  cost: Money;
  tokens: number;
  pricedTokens: number;
}

export const costTotal = (cost: Money, inputs: Pick<CostInputs, 'tokens' | 'pricedTokens'>): CostTotal => ({
  cost,
  tokens: tokenTotal(inputs.tokens),
  pricedTokens: tokenTotal(inputs.pricedTokens),
});

/** What a total's statement prices: the priced tokens beside the dollars, or with nothing priced all the tokens and no cost, never "0 tokens" (Behaviour 5). */
export const priced = ({ cost, tokens, pricedTokens }: CostTotal): { tokens: number; cost: Money | null } =>
  pricedTokens === 0 && tokens > 0 ? { tokens, cost: null } : { tokens: pricedTokens, cost };

/** What a sentence adds after the statement of a total that has priced and unpriced tokens; nothing when it has only one kind (Failure 26). */
export const unpricedTokens = ({ tokens, pricedTokens }: CostTotal, exact = false): string =>
  pricedTokens > 0 && tokens > pricedTokens ? `, and ${(exact ? exactTokens : formatTokens)(tokens - pricedTokens)} with no price` : '';

/** A length of time: 45 s, 3 min, 4 h, 1 h 48 min, and from two days on 2 days. */
export function formatDuration(ms: number): string {
  if (ms < MINUTE && Math.round(ms / 1000) < 60) return `${Math.round(ms / 1000)} s`;
  const minutes = Math.round(ms / MINUTE);
  if (minutes < 60) return `${minutes} min`;
  if (minutes >= 48 * 60) return `${Math.round(minutes / (24 * 60))} days`;
  return `${Math.floor(minutes / 60)} h${minutes % 60 > 0 ? ` ${minutes % 60} min` : ''}`;
}

/** The tokens a request or ping wrote to the cache, among the ones its dollars price (Behaviour 18). */
export const writtenTokens = ({ pricedTokens: t }: CostInputs): number => t.write5m + t.write1h + t.writeUnsplit;

/** A total with the requests and pings it sums, which the difference between two of them is read from. */
export interface Priced {
  total: Money;
  inputs: CostInputs;
}

/** What a choice wrote and cost against what was paid: the tokens written less actual's, and each end of the dollar range less the same end of actual's. */
export interface Difference {
  tokens: number;
  cost: Money;
}

export function difference(row: Priced, actual: Priced | undefined): Difference {
  const [a, b] = [row.total, actual?.total ?? NO_MONEY];
  return { tokens: writtenTokens(row.inputs) - (actual ? writtenTokens(actual.inputs) : 0), cost: { point: a.point - b.point, low: a.low - b.low, high: a.high - b.high } };
}

/** The difference as a cell or a bar reads it: the point dollars, signed. */
export const shortDifference = ({ cost }: Difference): string => signedUsd(cost.point);

const signedUsd = (n: number): string => (n === 0 ? usd(0) : `${n < 0 ? '-' : '+'}${usd(Math.abs(n))}`);

/** The two ends of a difference's dollars, the smaller first. */
export const differenceEnds = ({ cost }: Difference): [number, number] => [Math.min(cost.low, cost.high), Math.max(cost.low, cost.high)];

/** The signed range of a difference for a cell or a bar in Accessible: both ends, or the one figure. */
export function fullDifference(diff: Difference): string {
  const [low, high] = differenceEnds(diff).map(signedUsd);
  return low === high ? shortDifference(diff) : `${low} to ${high}`;
}

/** The range of a difference in words: the smaller amount first, and both directions named when the ends fall on both sides of zero; null when the ends print the same. */
export function differenceRange(diff: Difference): string | null {
  const [low, high] = differenceEnds(diff);
  if (low < 0 && high > 0) return `between ${usd(-low)} less and ${usd(high)} more`;
  const [near, far] = [Math.min(Math.abs(low), Math.abs(high)), Math.max(Math.abs(low), Math.abs(high))];
  const range = formatRange({ point: far, low: near, high: far });
  return range && `${range} ${diff.cost.point < 0 ? 'less' : 'more'}`;
}

/** The difference's dollars as prose reads them: "~$2.64 less", or in full the range. */
export const differenceAmount = (diff: Difference, exact = false): string =>
  (exact && differenceRange(diff)) || `${estimate(Math.abs(diff.cost.point))} ${diff.cost.point < 0 ? 'less' : 'more'}`;

/** The words round a difference's token count, which a screen draws as its own figure; no count when nothing differs. */
export function differenceWords({ tokens }: Difference): { lead: string; count: number | null; tail: string } {
  if (tokens === 0) return { lead: 'wrote no more and no fewer tokens to the cache', count: null, tail: '' };
  return { lead: 'wrote ', count: Math.abs(tokens), tail: ` ${tokens < 0 ? 'fewer' : 'more'} tokens to the cache` };
}

/** The difference worded to follow a name and precede "than what you did": "wrote 1.0M fewer tokens to the cache (~$2.64 less)". */
export function differenceSentence(diff: Difference, exact = false): string {
  const { lead, count, tail } = differenceWords(diff);
  const figure = count === null ? '' : (exact ? exactCount : formatCount)(count);
  return `${lead}${figure}${tail} (${differenceAmount(diff, exact)})`;
}

/** A countdown: m:ss under an hour, h:mm:ss from there on. */
export function formatCountdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const pad = (n: number): string => String(n).padStart(2, '0');
  const [h, m] = [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60)];
  return h > 0 ? `${h}:${pad(m)}:${pad(seconds % 60)}` : `${m}:${pad(seconds % 60)}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A price file's checked date, "2026-12-11", as "11 Dec 2026"; read as text, so no time zone moves the day. */
export function formatPriceDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  return `${day} ${MONTHS[(month ?? 1) - 1]} ${year}`;
}

/** The 24-hour clock time in the local time zone: 14:05. */
export function formatHourMinute(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A clock time with its date: 27 Dec 14:17. */
export function formatDayTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${formatHourMinute(ts)}`;
}

export interface Named {
  title: string | null;
  project: string;
  startTs: number | null;
}

/** A session by its title, else its project's name and start time, else its project's name alone (Behaviour 12); its id is shown nowhere. */
export const sessionName = (s: Named): string => s.title ?? (s.startTs === null ? s.project : `${s.project} ${formatDayTime(s.startTs)}`);

/**
 * A subagent run as plain text: "<agent type>: <description>", the description alone with no agent type, "subagent" with no task.
 * Away from its parent's card or page the parent's name follows in brackets (Behaviour 13); the interface shows the agent type as a badge instead.
 */
export function runName(task: RunTask | null, parent: Named, isUnderParent = false): string {
  const own = task ? (task.agentType ? `${task.agentType}: ${task.description}` : task.description) : 'subagent';
  return isUnderParent ? own : `${own} (${sessionName(parent)})`;
}

/** What a value the log lacks reads as, in the heading and the copy table alike (Failure 25). */
export const NOT_IN_LOG = 'not in the log';

/** A cache window's length as the interface words it; WINDOW_NAMES is the same with "window" after it. */
export const WINDOW_LENGTHS: Record<Window, string> = { '5m': '5-minute', '1h': '1-hour' };

export const WINDOW_NAMES: Record<Window, string> = { '5m': `${WINDOW_LENGTHS['5m']} window`, '1h': `${WINDOW_LENGTHS['1h']} window` };

/**
 * The cache window a timeline's heading names, each change with the time of the first request on the new window. Only requests whose
 * write recorded a window count: before the first write the 1-hour window is a fallback for the arithmetic, not a fact (Failure 24). A
 * timeline that wrote only unsplit says its window is not in the log; "no cache write" is for one on which no request wrote.
 */
export function windowHeading(timeline: Pick<TimelineView, 'requests'>): string {
  const writes = timeline.requests.filter((r) => r.tokens.write5m + r.tokens.write1h > 0).sort((a, b) => a.logIndex - b.logIndex);
  const parts: string[] = [];
  let current: Window | null = null;
  for (const r of writes) {
    if (r.window === current) continue;
    parts.push(current === null ? WINDOW_NAMES[r.window] : `${WINDOW_NAMES[r.window]} from ${formatHourMinute(r.ts)}`);
    current = r.window;
  }
  if (parts.length > 0) return parts.join(', ');
  return timeline.requests.some((r) => r.tokens.writeUnsplit > 0) ? `window ${NOT_IN_LOG}` : 'no cache write';
}

/** What each rewrite cause is called wherever a person reads it; the glossary's term stays in stored and copied data (Behaviour 32, 33). */
const CAUSE_NAMES: Record<RewriteCause, string> = {
  compaction: 'Conversation compacted',
  expiry: 'Cache timed out',
  'model switch': 'Model changed',
  'early prefix change': 'Start of the prompt changed',
  unknown: 'Cause not found',
};

/** The plain name of a cause alone, for a count of rewrites that have no one change to name. */
export const causeName = (cause: RewriteCause): string => CAUSE_NAMES[cause];

/** The rewrite cause as the page words it; an early prefix change names what changed and an unknown one says which of its two reasons applies. */
export function causeLabel(r: Rewrite): string {
  const name = CAUSE_NAMES[r.cause];
  if (r.cause === 'unknown') return `${name}: ${r.isDetailMissing ? 'the log lacks the detail' : 'nothing in the request changed'}`;
  return r.cause === 'early prefix change' ? `${name}: ${r.changed.join(', ')}` : name;
}

const ADVICE: Record<Exclude<RewriteCause, 'unknown'>, string> = {
  compaction: 'Nothing to fix: a summary is a new start. Compacting just before a break, while the cache is warm, costs less than compacting after it.',
  expiry: 'Come back inside the cache window, or use the 1-hour window. Notify before cold, in Settings, can call you back in time.',
  'model switch': 'Pick the model at the start: each model keeps a cache of its own.',
  'early prefix change': 'Change tools, MCP servers, the system prompt and settings between sessions, not during one.',
};

const MISSING_DETAIL = 'A request record is missing, so a change could not be seen. Newer Claude Code versions write them.';
const NO_CHANGE = 'Both request records show no change, so there is nothing to change on your side.';
/** The two reasons of an unknown cause given as alternatives, for a total over many rewrites. */
const EITHER_REASON = 'either a request record is missing, so a change could not be seen, or both records show no change.';

/** The line saying what to do about a cause; an unknown one gives the explanation of its reason, or, when the reason is not known (a total over many rewrites), the two as alternatives. */
export function causeAdvice(cause: RewriteCause, isDetailMissing?: boolean): string {
  if (cause !== 'unknown') return ADVICE[cause];
  return `Nothing to do: ${isDetailMissing === undefined ? EITHER_REASON : isDetailMissing ? MISSING_DETAIL : NO_CHANGE}`;
}

/** The words of a fired notify, the same on both channels: the session's name, the time left before cold, and the wake costs as cost statements (Behaviour 17, 21). */
export function noticeText(notice: Notice): { title: string; body: string } {
  const left = notice.expiresAt - notice.at;
  const warmth = left > 0 ? `${Math.ceil(left / MINUTE)} min left before cold` : `cold since ${formatDayTime(notice.expiresAt)}`;
  const { wake } = notice;
  const costs = wake
    ? `wake now re-reads ${costStatement(wake.tokens, wake.now)}, after expiry rewrites it for ${estimate(wake.cold.point)}`
    : 'no price for this model';
  return { title: sessionName(notice), body: `${warmth}\n${costs}` };
}

/** The words of a rewrite alert, the same on both channels: the session, the conversation, the cause and what changed, then the rewritten tokens with the extra cost they price. */
export function alertText({ session, run, rewrite }: AlertRewrite): { title: string; body: string } {
  const conversation = run ? runName(run.task, session) : 'the session';
  const rewrote = costStatement(rewrite.tokens, rewrite.extra, { more: true });
  return { title: `Rewrite alert: ${sessionName(session)}`, body: `${conversation}: ${causeLabel(rewrite)}\nrewrote ${rewrote}` };
}

// Pure: the words and numbers both the interface and the server show, so the Windows notification and the browser one read the same (Behaviour 17).
import { MINUTE } from './keepWarm';
import type { Notice } from './live';
import { NO_MONEY, type Money, type Window } from './pricing';
import type { AlertRewrite, Rewrite, RewriteCause } from './rewrites';
import { tokenTotal, type CostInputs, type RunTask, type TimelineView } from './sessions';

/** Four decimals under a dollar, two above, unless the caller picks: a wake cost on the card is read at a glance, to the cent. */
export const usd = (n: number, decimals = Math.abs(n) < 1 ? 4 : 2): string => `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(decimals)}`;

/** Dollars for every tick of one axis, at the decimals `usd` gives the largest amount on it: $0.62 beside $3.10, not $0.6197. */
export const usdScale = (extent: number) => (n: number): string => usd(n, Math.abs(extent) < 1 ? 4 : 2);

/** Both ends of a range carry the decimals the larger end calls for, and a range whose ends print the same shows once (Behaviour 2, 3). */
export function formatMoney(m: Money, decimals = Math.max(Math.abs(m.low), Math.abs(m.high)) < 1 ? 4 : 2): string {
  const [low, high] = [usd(m.low, decimals), usd(m.high, decimals)];
  return low === high ? low : `${low} to ${high}`;
}

/** A count with its noun, in the singular at one: 1 break, 3 breaks. */
export const countOf = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** A token count to read at a glance, with the unit: 100,503 tokens. */
export const formatTokens = (n: number): string => `${n.toLocaleString('en-US')} tokens`;

/** A count in millions or thousands for a label with little room: 80.8k. A count that would round to 1000.0k reads 1.0M. */
export function compactCount(n: number): string {
  const thousands = (n / 1000).toFixed(1);
  return n >= 1_000_000 || thousands === '1000.0' ? `${(n / 1_000_000).toFixed(1)}M` : `${thousands}k`;
}

/** A token count in millions or thousands, for a cell or a tip that has little room: 80.8k tokens. */
export const formatCompactTokens = (n: number): string => (n < 1000 ? formatTokens(n) : `${compactCount(n)} tokens`);

/** A price per million tokens, wherever a rate is shown: $3 per 1M tokens. */
export const perMillion = (dollars: number): string => `$${dollars} per 1M tokens`;

export interface StatementOptions {
  /** `plain` unless given: `full` ends in "at API prices", `short` fits a cell or a chart tip. */
  form?: 'full' | 'plain' | 'short';
  /** The figure is a difference between two prices. */
  more?: boolean;
  /** Added inside the brackets of the full and plain forms; the short form, a null cost and `more` ignore it. */
  penalty?: Money;
  /** Dollar decimals for both ends; left out, the larger end decides. */
  decimals?: number;
}

/**
 * A cost worded as the tokens it prices and then the dollars: "80,812 tokens (about $0.15 to $0.24 at API prices)". The tokens are
 * exactly what the cost prices, and the statement holds no verb: the sentence around it supplies one. `cost` null: the model has no price.
 */
export function costStatement(tokens: number, cost: Money | null, { form = 'plain', more = false, penalty, decimals }: StatementOptions = {}): string {
  if (form === 'short') return cost ? `${formatCompactTokens(tokens)}, ${formatMoney(cost, decimals)}${more ? ' more' : ''}` : `${formatCompactTokens(tokens)}, no price`;
  if (!cost) return `${formatTokens(tokens)} (no price for this model)`;
  const extra = !more && penalty ? `, a penalty of ${formatMoney(penalty, decimals)}` : '';
  const suffix = form === 'full' ? `${extra ? ',' : ''} at API prices` : '';
  return `${formatTokens(tokens)} (about ${formatMoney(cost, decimals)}${more ? ' more' : ''}${extra}${suffix})`;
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

/** The statement of a total: the priced tokens beside the dollars, or with nothing priced all the tokens and no cost, never "0 tokens" (Behaviour 5). */
export function totalStatement({ cost, tokens, pricedTokens }: CostTotal, options?: StatementOptions): string {
  return pricedTokens === 0 && tokens > 0 ? costStatement(tokens, null, options) : costStatement(pricedTokens, cost, options);
}

/** What a sentence adds after the statement of a total that has priced and unpriced tokens; nothing when it has only one kind (Failure 26). */
export const unpricedTokens = ({ tokens, pricedTokens }: CostTotal): string =>
  pricedTokens > 0 && tokens > pricedTokens ? `, and ${formatTokens(tokens - pricedTokens)} with no price` : '';

/** A length of time rounded to the minute: 7 min, 4 h 5 min. */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / MINUTE);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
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

/** The difference as a cell or a bar reads it: the tokens written, then the point dollars, each signed (Behaviour 17, 18). */
export const shortDifference = ({ tokens, cost }: Difference): string =>
  `${tokens === 0 ? '' : tokens < 0 ? '-' : '+'}${formatCompactTokens(Math.abs(tokens))} written, ${cost.point < 0 ? '-' : '+'}${usd(Math.abs(cost.point))}`;

/** The two ends of a difference's dollars, the smaller first. */
export const differenceEnds = ({ cost }: Difference): [number, number] => [Math.min(cost.low, cost.high), Math.max(cost.low, cost.high)];

/**
 * The difference worded to follow a name and precede "than what you did": "wrote 1,015,085 fewer tokens to the cache (about $2.11 to
 * $3.30 less at API prices)". The ends are printed smaller amount first. The sentence's own "than what you did" follows it, so equal tokens
 * read "wrote no more and no fewer tokens", and ends on both sides of zero read "between $0.40 less and $1.10 more". Plain unless given:
 * only the full form ends in "at API prices", which a panel says once, with its first figure (e2-tokens-first Behaviour 7).
 */
export function differenceSentence(diff: Difference, { form = 'plain' }: { form?: 'full' | 'plain' } = {}): string {
  const { tokens, cost } = diff;
  const [low, high] = differenceEnds(diff);
  const [near, far] = [Math.min(Math.abs(low), Math.abs(high)), Math.max(Math.abs(low), Math.abs(high))];
  const decimals = far < 1 ? 4 : 2;
  const range = low < 0 && high > 0 ? `between ${usd(-low, decimals)} less and ${usd(high, decimals)} more` : `${formatMoney({ point: far, low: near, high: far }, decimals)} ${cost.point < 0 ? 'less' : 'more'}`;
  const wrote = tokens === 0 ? 'wrote no more and no fewer tokens to the cache' : `wrote ${Math.abs(tokens).toLocaleString('en-US')} ${tokens < 0 ? 'fewer' : 'more'} tokens to the cache`;
  return `${wrote} (about ${range}${form === 'full' ? ' at API prices' : ''})`;
}

/** Minutes and seconds, as a countdown reads. */
export function formatCountdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The 24-hour clock time in the local time zone: 14:05. */
export function formatHourMinute(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The 24-hour clock time with seconds in the local time zone: 14:05:09. */
export const formatClockSeconds = (ts: number): string => `${formatHourMinute(ts)}:${String(new Date(ts).getSeconds()).padStart(2, '0')}`;

/** Weekday, day and month in the local time zone: Thu 11 Dec. */
function formatDate(ts: number): string {
  const d = new Date(ts);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** Weekday, day, month and 24-hour time in the local time zone, as "cold since" reads: Thu 11 Dec 14:05. */
export const formatDayTime = (ts: number): string => `${formatDate(ts)} ${formatHourMinute(ts)}`;

/** Every full timestamp: weekday, day, month and 24-hour time with seconds, in the local time zone: Thu 11 Dec 14:05:09. */
export const formatTime = (ts: number): string => `${formatDate(ts)} ${formatClockSeconds(ts)}`;

export interface Named {
  title: string | null;
  project: string;
  startTs: number | null;
}

/** A session by its title, else its project's name and start time, else its project's name alone (Behaviour 12); its id is shown nowhere. */
export const sessionName = (s: Named): string => s.title ?? (s.startTs === null ? s.project : `${s.project} ${formatTime(s.startTs)}`);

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
    ? `wake now re-reads ${costStatement(wake.tokens, wake.now, { form: 'full', decimals: 2 })}, after expiry rewrites ${costStatement(wake.tokens, wake.cold, { decimals: 2 })}`
    : 'no price for this model';
  return { title: sessionName(notice), body: `${warmth}\n${costs}` };
}

/** The words of a rewrite alert, the same on both channels: the session, the conversation, the cause and what changed, then the rewritten tokens with the extra cost they price. */
export function alertText({ session, run, rewrite }: AlertRewrite): { title: string; body: string } {
  const conversation = run ? runName(run.task, session) : 'the session';
  const rewrote = costStatement(rewrite.tokens, rewrite.extra, { form: 'full', more: true, decimals: 2 });
  return { title: `Rewrite alert: ${sessionName(session)}`, body: `${conversation}: ${causeLabel(rewrite)}\nrewrote ${rewrote}` };
}

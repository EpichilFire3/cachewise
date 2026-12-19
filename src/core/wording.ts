// Pure: the words and numbers both the interface and the server show, so the Windows notification and the browser one read the same (Behaviour 17).
import { MINUTE } from './keepWarm';
import type { Notice } from './live';
import type { Money, Window } from './pricing';
import type { AlertRewrite, Rewrite } from './rewrites';
import type { RunTask, TimelineView } from './sessions';

/** Four decimals under a dollar, two above, unless the caller picks: a wake cost on the card is read at a glance, to the cent. */
export const usd = (n: number, decimals = Math.abs(n) < 1 ? 4 : 2): string => `${n < 0 ? '-' : ''}$${Math.abs(n).toFixed(decimals)}`;

/** Dollars for every tick of one axis, at the decimals `usd` gives the largest amount on it: $0.62 beside $3.10, not $0.6197. */
export const usdScale = (extent: number) => (n: number): string => usd(n, Math.abs(extent) < 1 ? 4 : 2);

export const formatMoney = (m: Money, decimals?: number): string =>
  m.low === m.high ? usd(m.point, decimals) : `${usd(m.low, decimals)} to ${usd(m.high, decimals)}`;

/** A token count to read at a glance, with the unit: 100,503 tokens. */
export const formatTokens = (n: number): string => `${n.toLocaleString('en-US')} tokens`;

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

/** The rewrite cause as the page words it; an unknown one says which of its two reasons applies. */
export function causeLabel(r: Rewrite): string {
  if (r.cause === 'unknown') return r.isDetailMissing ? 'unknown: the log lacks the detail' : 'unknown: nothing in the request changed';
  return r.cause === 'early prefix change' ? `early prefix change: ${r.changed.join(', ')}` : r.cause;
}

/** The words of a fired notify, the same on both channels: the session's name, the time left before cold, and the wake costs (Behaviour 17). */
export function noticeText(notice: Notice): { title: string; body: string } {
  const left = notice.expiresAt - notice.at;
  const warmth = left > 0 ? `${Math.ceil(left / MINUTE)} min left before cold` : `cold since ${formatDayTime(notice.expiresAt)}`;
  const wake = notice.wake ? `wake now ${formatMoney(notice.wake.now, 2)}, after expiry ${formatMoney(notice.wake.cold, 2)}` : 'no price for this model';
  return { title: sessionName(notice), body: `${warmth}\n${wake}` };
}

/** The words of a rewrite alert, the same on both channels: the session, the conversation, the cause and what changed, the rewritten tokens and the extra cost. */
export function alertText({ session, run, rewrite }: AlertRewrite): { title: string; body: string } {
  const conversation = run ? runName(run.task, session) : 'the session';
  const cost = rewrite.extra ? formatMoney(rewrite.extra) : 'no price';
  return { title: `Rewrite alert: ${sessionName(session)}`, body: `${conversation}: ${causeLabel(rewrite)}\n${formatTokens(rewrite.tokens)} rewritten, extra cost ${cost}` };
}

// Pure: what the server keeps of Claude Code's `prompt_cache`, and the words the live card and Settings use for it
// and for the two receipts (spec Behaviour 32 to 39, 43 and 44).
import type { Window } from './pricing';
import { WINDOW_NAMES, formatClockSeconds, formatHourMinute } from './wording';

interface MissCause {
  cause: string;
  count: number;
}

/** The fields of Claude Code's `prompt_cache` the server keeps. A field that is absent or of the wrong type is null: the card says it is not named. Times are in ms. */
export interface StatusLineReport {
  ttl: Window | null;
  warm: boolean | null;
  expiresAt: number | null;
  requests: number | null;
  misses: number | null;
  lastMissAt: number | null;
  lastMissCause: string | null;
  /** Claude Code's own cause labels with their counts, the first 20 in the order they arrived. */
  missCauses: MissCause[];
  /** When the report reached the server. */
  at: number;
}

const MAX_MISS_CAUSES = 20;
const LABEL = /^[A-Za-z0-9_ -]{1,40}$/;

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const label = (value: unknown): string | null => (typeof value === 'string' && LABEL.test(value) ? value : null);
const count = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null);
/** Claude Code gives epoch seconds; everything here is in ms. */
const toMs = (value: unknown): number | null => (typeof value === 'number' ? value * 1000 : null);

/** The report held for one `prompt_cache` as the snippet posted it: only the listed fields survive, each checked on its own. */
export function parseReport(promptCache: unknown, at: number): StatusLineReport {
  const p = isRecord(promptCache) ? promptCache : {};
  const causes = isRecord(p.miss_causes) ? Object.entries(p.miss_causes) : [];
  return {
    ttl: p.ttl === '5m' || p.ttl === '1h' ? p.ttl : null,
    warm: typeof p.warm === 'boolean' ? p.warm : null,
    expiresAt: toMs(p.expires_at),
    requests: count(p.requests),
    misses: count(p.misses),
    lastMissAt: toMs(p.last_miss_at),
    lastMissCause: label(p.last_miss_cause),
    missCauses: causes
      .flatMap(([cause, n]): MissCause[] => (label(cause) !== null && count(n) !== null ? [{ cause, count: Number(n) }] : []))
      .slice(0, MAX_MISS_CAUSES),
    at,
  };
}

/** Whether Claude Code says the cache is cold at `now`: null when the report names neither warmth nor expiry. */
function isReportCold(report: StatusLineReport, now: number): boolean | null {
  if (report.warm === false || (report.expiresAt !== null && report.expiresAt <= now)) return true;
  return report.warm === true || report.expiresAt !== null ? false : null;
}

/** The card's "Claude Code says" line (Behaviour 38 and 44). */
export function saysLine(report: StatusLineReport, now: number): string {
  const prefix = `Claude Code says (at ${formatClockSeconds(report.at)}): `;
  const cold = isReportCold(report, now);
  if (cold) return `${prefix}cold since ${formatHourMinute(report.expiresAt !== null && report.expiresAt <= now ? report.expiresAt : report.at)}`;
  const window = report.ttl === null ? 'window not named' : WINDOW_NAMES[report.ttl];
  if (report.expiresAt !== null) return `${prefix}${window}, expires ${formatHourMinute(report.expiresAt)}`;
  return `${prefix}${window}, expiry not named${cold === null ? ', warmth not named' : ''}`;
}

/** The card's miss line, or null when the report names no miss count (Behaviour 38 and 43). */
export function missesLine(report: StatusLineReport): string | null {
  const { misses, lastMissAt, lastMissCause } = report;
  if (misses === null) return null;
  if (misses === 0) return 'no misses';
  const total = `${misses} misses`;
  if (lastMissAt === null) return lastMissCause === null ? `${total}, time and cause not named` : `${total}; last miss, time not named: ${lastMissCause}`;
  const time = `last miss ${formatHourMinute(lastMissAt)}`;
  return lastMissCause === null ? `${total}; ${time}, cause not named` : `${total}; ${time}: ${lastMissCause}`;
}

/** What cachewise's own card says about the cache, for the comparison. */
interface OwnReading {
  window: Window;
  expiresAt: number;
  isCold: boolean;
}

/** Window, expiry (more than 60 s apart) or coldness differ; only what both sides name is compared (Behaviour 38 and 44). */
export function differs(report: StatusLineReport, own: OwnReading, now: number): boolean {
  const cold = isReportCold(report, now);
  return (
    (report.ttl !== null && report.ttl !== own.window) ||
    (cold !== null && cold !== own.isCold) ||
    (report.expiresAt !== null && Math.abs(report.expiresAt - own.expiresAt) > 60_000)
  );
}

export type HookOutcome = 'read early' | 'ignored, route off' | 'no such session';
export type StatusLineOutcome = 'kept' | 'no such session';

/** The last post of one route that carried a usable session id, held in memory only (Behaviour 32 and 39). */
export interface Receipt<Outcome extends string> {
  at: number;
  sessionId: string;
  /** What names the session where Settings shows it; null: the post named a session the log folder does not hold. */
  sessionName: string | null;
  outcome: Outcome;
}

export interface Receipts {
  /** When the server started, for "since cachewise started". */
  startedAt: number;
  hook: Receipt<HookOutcome> | null;
  statusLine: Receipt<StatusLineOutcome> | null;
  /** When each route first received a post that carried a usable session id; null until there is one (optional, so a state built by hand need not name them). Unlike `at`, a later post leaves it as it was (setup's "connected at"). */
  firstHookAt?: number | null;
  firstStatusLineAt?: number | null;
}

const RECEIPT_WORDS = { hook: 'Last hook received', statusLine: 'Last status line report' };

/** Settings' line for one receipt (Behaviour 33, 39 and Addendum 1, Behaviour 38): a session the log folder lacks gets no outcome text. The screen words the case of no receipt, which links to the Guide. */
export function receiptLine(kind: keyof typeof RECEIPT_WORDS, receipt: Receipt<string>): string {
  const at = `${RECEIPT_WORDS[kind]} at ${formatClockSeconds(receipt.at)}`;
  if (receipt.sessionName === null) return `${at} from a session not in the log folder`;
  return `${at} from session ${receipt.sessionName}: ${receipt.outcome}`;
}

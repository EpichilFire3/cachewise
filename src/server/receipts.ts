import type { LiveCard } from '../core/live';
import type { HookOutcome, Receipts, StatusLineReport } from '../core/statusLine';

/** The last post of each snippet route and the status line reports, in memory only: nothing here reaches the disk or outlives the server (Behaviour 32 and 39). */
export function createReceipts() {
  const startedAt = Date.now();
  let hook: Receipts['hook'] = null;
  let statusLine: Receipts['statusLine'] = null;
  // One report per session, until its card leaves Live or the server stops.
  const reports = new Map<string, StatusLineReport>();

  return {
    reports: (): ReadonlyMap<string, StatusLineReport> => reports,
    holdsReports: (): boolean => reports.size > 0,
    /** Forgets every report, as the server stopping does. */
    clear: (): void => reports.clear(),
    current: (): Receipts => ({ startedAt, hook, statusLine }),
    hookReceived: (sessionId: string, outcome: HookOutcome): void => {
      hook = { at: Date.now(), sessionId, outcome };
    },
    /** The report is kept only for a known session; the receipt says which. */
    statusLineReceived: (sessionId: string, report: StatusLineReport, isKnown: boolean): void => {
      if (isKnown) reports.set(sessionId, report);
      statusLine = { at: report.at, sessionId, outcome: isKnown ? 'kept' : 'no such session' };
    },
    /** Drops the report of a session whose card is no longer live. */
    prune: (cards: LiveCard[]): void => {
      for (const id of reports.keys()) {
        if (!cards.some((c) => c.sessionId === id)) reports.delete(id);
      }
    },
  };
}

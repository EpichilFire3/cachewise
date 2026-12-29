import type { LiveCard } from '../core/live';
import type { HookOutcome, Receipts, StatusLineReport } from '../core/statusLine';

/** The last post of each snippet route and the status line reports, in memory only: nothing here reaches the disk or outlives the server (Behaviour 32 and 39). */
export function createReceipts() {
  const startedAt = Date.now();
  let hook: Receipts['hook'] = null;
  let statusLine: Receipts['statusLine'] = null;
  let firstHookAt: number | null = null;
  let firstStatusLineAt: number | null = null;
  // One report per session, until its card leaves Live or the server stops.
  const reports = new Map<string, StatusLineReport>();

  return {
    reports: (): ReadonlyMap<string, StatusLineReport> => reports,
    holdsReports: (): boolean => reports.size > 0,
    /** Forgets every report, as the server stopping does. */
    clear: (): void => reports.clear(),
    current: (): Receipts => ({ startedAt, hook, statusLine, firstHookAt, firstStatusLineAt }),
    hookReceived: (sessionId: string, sessionName: string | null, outcome: HookOutcome): void => {
      hook = { at: Date.now(), sessionId, sessionName, outcome };
      firstHookAt ??= hook.at;
    },
    /** The report is kept only for a known session; the receipt says which. */
    statusLineReceived: (sessionId: string, sessionName: string | null, report: StatusLineReport): void => {
      if (sessionName !== null) reports.set(sessionId, report);
      statusLine = { at: report.at, sessionId, sessionName, outcome: sessionName === null ? 'no such session' : 'kept' };
      firstStatusLineAt ??= report.at;
    },
    /** Drops the report of a session whose card is no longer live. */
    prune: (cards: LiveCard[]): void => {
      for (const id of reports.keys()) {
        if (!cards.some((c) => c.sessionId === id)) reports.delete(id);
      }
    },
  };
}

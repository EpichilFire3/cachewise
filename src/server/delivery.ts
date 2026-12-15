// Where a fired notify goes: the selected channel, then the other, and the removal of a Windows notification when the user comes back.
import type { Channel, HookRecord, NewRecord, Notice, RewriteAlert } from '../core/live';
import type { SessionView } from '../core/sessions';
import { noticeText } from '../core/wording';
import { clickTarget, detailUrl } from './clickTarget';
import type { Attempt, WindowsChannel } from './windowsNotify';

/** How long a fired notify waits for its open tabs to report whether they showed it. */
const REPORT_WAIT_MS = 3000;

const NO_TAB: Attempt = { ok: false, reason: 'no tab open' };
const NOT_SHOWN: Attempt = { ok: false, reason: 'the tab did not show it' };

/** The away gap a notify belongs to, and when it was due. */
export interface Fire {
  sessionId: string;
  awayStart: number;
  dueAt: number;
}

/** A fired notify waiting for its open tabs: settled when one shows it, when all say they did not, or when the wait ends. */
interface Awaiting {
  tabs: number;
  reports: number;
  settle: (attempt: Attempt) => void;
}

/** A fired notify on its way through the channels; recorded once, by whoever gets there first (a channel, or the server stopping). */
export interface Flight {
  fire: Fire;
  tabOpen: boolean;
  reasons: Partial<Record<Channel, string>>;
  done: boolean;
}

export interface DeliveryDeps {
  windows: WindowsChannel;
  logDir: string;
  port: () => number;
  channel: () => Channel;
  /** How many tabs are listening, and showing a notice to them. */
  tabs: () => number;
  show: (notice: Notice) => void;
  showAlert: (alert: RewriteAlert) => void;
  /** Runs `make` among the other changes of live state; a record it returns is written to the hook log and broadcast. */
  commit: (make: () => NewRecord | null) => Promise<void>;
  report: (error: unknown) => void;
}

export interface Delivery {
  /** Sends a fired notify on its way; the flight is recorded when a channel delivers or both have failed. */
  start: (fire: Fire, tabOpen: boolean, notice: Notice, session: SessionView) => void;
  /** Sends a rewrite alert through the selected channel, then the other; resolves once one delivered or both could not. Nothing is recorded. */
  alert: (alert: RewriteAlert) => Promise<void>;
  /** A tab's report of whether it showed the rewrite alert just sent for the session. */
  reportAlert: (sessionId: string, shown: boolean) => void;
  /** A tab's report of whether it showed the notification; resolves once the fire is recorded. A late report changes nothing (Failure 33). */
  reportNotice: (sessionId: string, shown: boolean) => Promise<void>;
  /** Learns from the hook log which sessions have a Windows notification standing for an away gap still open, so a restart does not forget them (Failure 34). */
  restore: (records: HookRecord[], isOpen: (sessionId: string, awayStart: number) => boolean) => void;
  /** Removes the Windows notification of each session whose away gap has closed; tried once, and a failure touches nothing else (Failure 34). */
  removeClosed: (isClosed: (sessionId: string, awayStart: number) => boolean) => void;
  /** Ends every flight still on its way, handing each to `write` so it is recorded once. */
  stop: (write: (flight: Flight) => void) => void;
}

export function createDelivery({ windows, logDir, port, channel, tabs, show, showAlert, commit, report }: DeliveryDeps): Delivery {
  const awaiting = new Map<string, Awaiting>();
  const flights = new Map<Flight, Promise<void>>();
  /** The away gap start of the Windows notification each session has standing, so closing the gap can remove it. */
  const standing = new Map<string, number>();

  /** The notification goes to open tabs; the first to show it settles the attempt, as do all of them failing or the wait running out. `key` names it among the reports. */
  function tryBrowser(key: string, send: () => void): Promise<Attempt> {
    const open = tabs();
    if (open === 0) return Promise.resolve(NO_TAB);
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle(NOT_SHOWN), REPORT_WAIT_MS);
      timer.unref();
      const settle = (attempt: Attempt): void => {
        clearTimeout(timer);
        if (awaiting.get(key) === a) awaiting.delete(key);
        resolve(attempt);
      };
      const a: Awaiting = { tabs: open, reports: 0, settle };
      awaiting.set(key, a);
      send();
    });
  }

  async function tryWindows(notice: Notice, session: SessionView): Promise<Attempt> {
    const { title, body } = noticeText(notice);
    return windows.send({ sessionId: session.id, title, body, launch: await clickTarget(session, logDir, port()) });
  }

  /** Records the flight once, as delivered by `by` or, with none, as not delivered. */
  function land(flight: Flight, by: Channel | null): Promise<void> {
    return commit(() => {
      if (flight.done) return null;
      flight.done = true;
      flights.delete(flight);
      if (by === 'windows') standing.set(flight.fire.sessionId, flight.fire.awayStart);
      return { kind: 'fired', ...flight.fire, delivered: by !== null, tabOpen: flight.tabOpen, channel: by, ...(by === null && { reasons: flight.reasons }) };
    });
  }

  const channelOrder = (): Channel[] => (channel() === 'windows' ? ['windows', 'browser'] : ['browser', 'windows']);

  /** The selected channel tries, then the other, once each (Behaviour 15). */
  async function deliver(flight: Flight, notice: Notice, session: SessionView): Promise<void> {
    for (const by of channelOrder()) {
      if (flight.done) return;
      const attempt = await (by === 'browser' ? tryBrowser(notice.sessionId, () => show(notice)) : tryWindows(notice, session));
      if (attempt.ok) return land(flight, by);
      flight.reasons[by] = attempt.reason;
    }
    await land(flight, null);
  }

  /** A rewrite alert's reports are kept apart from the notify's, so one never settles the other. */
  const alertKey = (sessionId: string): string => `rewrite-alert:${sessionId}`;

  /** Counts a tab's report; true when it settled the attempt. */
  function settleReport(key: string, shown: boolean): boolean {
    const a = awaiting.get(key);
    if (!a) return false;
    a.reports += 1;
    if (!shown && a.reports < a.tabs) return false;
    a.settle(shown ? { ok: true } : NOT_SHOWN);
    return true;
  }

  return {
    alert: async (alert) => {
      for (const by of channelOrder()) {
        const attempt = await (by === 'browser'
          ? tryBrowser(alertKey(alert.sessionId), () => showAlert(alert))
          : windows.send({ sessionId: alert.sessionId, title: alert.title, body: alert.body, launch: detailUrl(alert.sessionId, port()), isAlert: true }));
        if (attempt.ok) return;
      }
    },
    reportAlert: (sessionId, shown) => void settleReport(alertKey(sessionId), shown),
    start: (fire, tabOpen, notice, session) => {
      const flight: Flight = { fire, tabOpen, reasons: {}, done: false };
      const run = deliver(flight, notice, session).catch(report);
      flights.set(flight, run);
      void run.finally(() => flights.delete(flight));
    },
    reportNotice: async (sessionId, shown) => {
      if (!settleReport(sessionId, shown)) return;
      await Promise.all([...flights].filter(([f]) => f.fire.sessionId === sessionId).map(([, run]) => run));
    },
    restore: (records, isOpen) => {
      // Later records of a session replace earlier ones: its newer notification replaced the older in Windows.
      for (const r of records) if (r.kind === 'fired' && r.channel === 'windows') standing.set(r.sessionId, r.awayStart);
      for (const [sessionId, awayStart] of standing) if (!isOpen(sessionId, awayStart)) standing.delete(sessionId);
    },
    removeClosed: (isClosed) => {
      for (const [sessionId, awayStart] of standing) {
        if (!isClosed(sessionId, awayStart)) continue;
        standing.delete(sessionId);
        void windows.remove(sessionId).catch(() => undefined);
      }
    },
    stop: (write) => {
      for (const flight of flights.keys()) {
        flight.done = true;
        write(flight);
      }
      for (const a of [...awaiting.values()]) a.settle(NOT_SHOWN);
      flights.clear();
      awaiting.clear();
    },
  };
}

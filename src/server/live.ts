// The live side of the server: reads the transcripts again when they change, keeps each session's notify timer,
// and pushes state to the open tabs. Parsing and card building are the same functions the history uses (spec 26).
import { watch, type FSWatcher } from 'node:fs';
import { buildGate, buildJustColdCards, buildLiveCards, buildNotice, wakeCostsOf, type Gate, type HookRecord, type LiveCard, type NewRecord, type Notice, type RewriteAlert } from '../core/live';
import { awayGapRequests, dueTime } from '../core/hook';
import { closedAwayGaps } from '../core/replay';
import type { HookOutcome, Receipts, StatusLineReport } from '../core/statusLine';
import { findAlertRewrites } from '../core/rewrites';
import { alertText, sessionName } from '../core/wording';
import type { Config } from './config';
import { createDelivery } from './delivery';
import { loadHistory, scanSignature, type History } from './history';
import { narrowHomeFolder } from './homeFolder';
import { appendHookRecord, appendHookRecordSync, loadHookLog } from './hookLog';
import { loadSettings, saveSettings, type LiveSettings, type SettingsPatch } from './liveSettings';
import { createMarks, type MarksStore } from './marks';
import { createReceipts } from './receipts';
import { createWindowsChannel, type RunPowerShell, type WindowsStatus } from './windowsNotify';

const SCAN_MS = 5000;
const DEBOUNCE_MS = 50;
export interface LiveSnapshot {
  logDir: string;
  /** Set when the server runs on the demo's made-up data (spec Behaviour 26). */
  demo?: true;
  found: boolean;
  now: number;
  cards: LiveCard[];
  /** The sessions that are not live and went cold 30 minutes ago or less; nothing but the screen's group reads it. */
  justCold: LiveCard[];
  settings: LiveSettings;
  /** The last hook post and status line post, held in memory only. */
  receipts: Receipts;
}

type LiveEvent = { type: 'live'; snapshot: LiveSnapshot } | { type: 'notify'; notice: Notice } | { type: 'alert'; alert: RewriteAlert };

export interface Live {
  /** Whether this is `cachewise --demo`. */
  demo: boolean;
  /** The port the hook snippet posts to: the configured one until the server listens, then the one it bound (a configured 0 is chosen by the system). */
  port: number;
  history: () => History;
  /** The names, pins and drops of the person, read at start; in the demo kept in memory only. */
  marks: MarksStore;
  snapshot: () => LiveSnapshot;
  settings: () => LiveSettings;
  /** Fired and missed notifies of one session, for its timeline. */
  records: (sessionId: string) => HookRecord[];
  /** A Claude Code hook event: records the receipt, and reads the named session early when the hook route is on and the session is known. */
  hookEvent: (sessionId: string) => Promise<void>;
  /** A status line post: records the receipt, and keeps the report when the session is known. */
  statusLineEvent: (sessionId: string, report: StatusLineReport) => void;
  updateSettings: (patch: SettingsPatch) => Promise<LiveSettings>;
  /** A tab's report of whether it showed the notification just fired for the session; resolves once the fire is recorded. */
  reportNotice: (sessionId: string, shown: boolean) => Promise<void>;
  /** Whether Windows notifications can be sent from here, and what has been written for them. */
  windowsStatus: () => Promise<WindowsStatus>;
  /** A tab's report of whether it showed the rewrite alert just sent for the session. */
  reportAlert: (sessionId: string, shown: boolean) => void;
  /** Cancels the session's pending notify for its current away gap; false when none is pending. */
  cancel: (sessionId: string) => Promise<boolean>;
  subscribe: (listener: (event: LiveEvent) => void) => () => void;
  /** Stops the live state; resolves once the reload already running has finished, after which nothing more is read or written. */
  close: () => Promise<void>;
}

interface Pending {
  sessionId: string;
  awayStart: number;
  dueAt: number;
  timer: NodeJS.Timeout;
}

const keyOf = (sessionId: string, awayStart: number): string => `${sessionId}:${awayStart}`;
const report = (error: unknown): void => console.error('cachewise live:', error);

/** The switches the demo holds off whatever the settings file or a request says: no hook route, no notifications, no rewrite alerts. */
const DEMO_OFF = { hookRoute: false, notifyOn: false, rewriteAlerts: false } as const;

export async function startLive(config: Config, runPowerShell?: RunPowerShell): Promise<Live> {
  const { logDir, homeDir } = config;
  const demo = config.demo === true;
  await narrowHomeFolder(homeDir);
  let settings: LiveSettings = { ...(await loadSettings(homeDir)), ...(demo && DEMO_OFF) };
  const marks = createMarks(homeDir, demo);
  await marks.ready;
  const records = await loadHookLog(homeDir);
  // At most one record per away gap, whatever its kind.
  const recorded = new Set(records.map((r) => keyOf(r.sessionId, r.awayStart)));
  const pending = new Map<string, Pending>();
  const windows = createWindowsChannel(runPowerShell);
  const listeners = new Set<(event: LiveEvent) => void>();
  let signature = await scanSignature(logDir);
  let history = await loadHistory(logDir, homeDir);
  let gate: Gate | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  // What is in the logs at the start sends no alert; a request seen again by a later read sends none a second time, whether or not alerts are on.
  const alerted = new Set(findAlertRewrites(history.sessions).map((a) => a.key));
  // One alert at a time: a session's newer alert replaces its older, and a tab's report is matched to the alert it answers.
  let alerting: Promise<unknown> = Promise.resolve();
  let isClosed = false;
  const receipts = createReceipts();

  /** Runs one change of live state at a time: reloads, settings, cancels and fires all touch the same timers. */
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn);
    chain = run.catch(() => undefined);
    return run;
  };

  /** What names a session on Settings; null when the log folder holds no such session. */
  const nameOf = (sessionId: string): string | null => {
    const session = history.sessions.find((s) => s.id === sessionId);
    return session ? sessionName(session) : null;
  };

  const findGap = (sessionId: string, awayStart: number) => history.sessions.find((s) => s.id === sessionId)?.awayGaps.find((g) => g.start === awayStart);

  const delivery = createDelivery({
    windows,
    logDir,
    port: () => live.port,
    channel: () => settings.notifyChannel,
    tabs: () => listeners.size,
    show: (notice) => emit({ type: 'notify', notice }),
    showAlert: (alert) => emit({ type: 'alert', alert }),
    commit: (make) =>
      exclusive(async () => {
        const entry = make();
        if (!entry) return;
        await record(entry);
        broadcast();
      }),
    report,
  });
  delivery.restore(records, (sessionId, awayStart) => findGap(sessionId, awayStart)?.end === null);

  function currentGate(): Gate {
    const closed = closedAwayGaps(history.sessions);
    if (!gate || closed.length !== gate.closed) gate = buildGate(closed);
    return gate;
  }

  const notifyDue = (): Record<string, number> => Object.fromEntries([...pending.values()].map((p) => [p.sessionId, p.dueAt]));

  /** The live cards with their status line reports; a report whose card is no longer live is dropped here. */
  function liveCards(): LiveCard[] {
    const cards = buildLiveCards(history.sessions, history.activity, { now: Date.now(), gate: currentGate, notifyDue: notifyDue(), reports: receipts.reports() });
    receipts.prune(cards);
    return cards;
  }

  function snapshot(): LiveSnapshot {
    const cards = liveCards();
    // No reports: a report lives with the live list (Behaviour 38), so a card in the group carries none.
    const justCold = buildJustColdCards(history.sessions, cards, { now: Date.now(), gate: currentGate, notifyDue: notifyDue() });
    return { logDir, demo: demo || undefined, found: history.found, now: Date.now(), cards, justCold, settings, receipts: receipts.current() };
  }

  function emit(event: LiveEvent): void {
    for (const listener of listeners) listener(event);
  }

  function broadcast(): void {
    if (listeners.size > 0) emit({ type: 'live', snapshot: snapshot() });
  }

  /** Stamps a record and marks its away gap recorded; the caller writes it to the hook log. */
  function stamp(entry: NewRecord): HookRecord {
    const session = history.sessions.find((s) => s.id === entry.sessionId);
    const wake = session && wakeCostsOf(session);
    const full: HookRecord = { ...entry, at: Date.now(), wakeNow: wake?.now ?? null, wakeCold: wake?.cold ?? null };
    recorded.add(keyOf(entry.sessionId, entry.awayStart));
    records.push(full);
    return full;
  }

  async function record(entry: NewRecord): Promise<void> {
    await appendHookRecord(homeDir, stamp(entry));
  }

  function clear(key: string): void {
    const p = pending.get(key);
    if (p) clearTimeout(p.timer);
    pending.delete(key);
  }

  /** Brings the pending notifies in line with the transcripts and settings: arms, re-arms, cancels, and records misses. */
  async function reconcile(): Promise<void> {
    if (isClosed) return;
    const wanted = new Map<string, Omit<Pending, 'timer'>>();
    const cancelled: Omit<Pending, 'timer'>[] = [];
    const missed: Omit<Pending, 'timer'>[] = [];
    const now = Date.now();
    if (settings.notifyOn) {
      for (const s of history.sessions) {
        const inGap = awayGapRequests(s);
        for (const [i, g] of s.awayGaps.entries()) {
          const dueAt = dueTime(inGap[i] ?? [], settings.notifyBeforeMinutes);
          const key = keyOf(s.id, g.start);
          const entry = { sessionId: s.id, awayStart: g.start, dueAt };
          // A notify pending for a gap still open stays under a new M, however far back its due time moves.
          if (dueAt < settings.notifyOnSince && !(g.end === null && pending.has(key))) continue;
          if (g.end !== null && g.end <= dueAt) {
            if (pending.has(key)) cancelled.push(entry);
          } else if (recorded.has(key)) {
            continue;
          } else if (dueAt > now || pending.has(key)) {
            // A pending notify that the new M has made due fires at once; only one the server never armed is missed.
            wanted.set(key, entry);
          } else {
            missed.push(entry);
          }
        }
      }
    }
    for (const [key, p] of pending) {
      if (wanted.get(key)?.dueAt !== p.dueAt) clear(key);
    }
    for (const c of cancelled) {
      await record({ kind: 'cancelled', ...c, delivered: null, tabOpen: null });
    }
    for (const m of missed) await record({ kind: 'missed', ...m, delivered: null, tabOpen: null });
    // A close during the writes above has already cleared the pending notifies; one armed now would fire after it.
    if (isClosed) return;
    for (const [key, w] of wanted) {
      if (pending.has(key)) continue;
      const timer = setTimeout(() => void fire(key, w.dueAt).catch(report), Math.max(0, w.dueAt - Date.now()));
      timer.unref();
      pending.set(key, { ...w, timer });
    }
  }

  async function fire(key: string, armedFor: number): Promise<void> {
    // A prompt typed in the last seconds may not be read yet: read before deciding.
    await refresh();
    await exclusive(async () => {
      const p = pending.get(key);
      const session = p && history.sessions.find((s) => s.id === p.sessionId);
      // A wakeup that arrived meanwhile has moved the due time: the notify is armed again for the later one.
      if (!p || !session || p.dueAt !== armedFor) return;
      clear(key);
      // Marked now, not when the record is written, so a reload during the wait does not call it missed.
      recorded.add(key);
      const notice = buildNotice(session, Date.now());
      const entry = { sessionId: p.sessionId, awayStart: p.awayStart, dueAt: p.dueAt };
      const tabOpen = listeners.size > 0;
      if (!notice) {
        await record({ kind: 'fired', ...entry, delivered: false, tabOpen });
      } else {
        delivery.start(entry, tabOpen, notice, session);
      }
      broadcast();
    });
  }

  /** Sends an alert for each rewrite the last read brought that no earlier read held. */
  function alertNew(): void {
    for (const rewrite of findAlertRewrites(history.sessions)) {
      if (alerted.has(rewrite.key)) continue;
      alerted.add(rewrite.key);
      if (!settings.rewriteAlerts) continue;
      const alert: RewriteAlert = { sessionId: rewrite.session.id, ...alertText(rewrite) };
      alerting = alerting.then(() => (isClosed ? undefined : delivery.alert(alert))).catch(report);
    }
  }

  async function reload(): Promise<void> {
    // Scans queued before a close still reach the chain; a load then would write the parse cache into a home folder its owner may be removing.
    if (isClosed) return;
    const next = await scanSignature(logDir);
    if (next === signature) return;
    history = await loadHistory(logDir, homeDir);
    // Only after the load: a reload that throws is tried again at the next scan.
    signature = next;
    alertNew();
    await reconcile();
    delivery.removeClosed((sessionId, awayStart) => {
      const gap = findGap(sessionId, awayStart);
      return gap !== undefined && gap.end !== null;
    });
  }

  function refresh(): Promise<void> {
    return exclusive(reload).then(() => {
      // A card can leave Live with no file changing, so a report is dropped on the scan, not only when a tab asks.
      if (receipts.holdsReports()) liveCards();
      broadcast();
    });
  }

  await reconcile();

  let debounce: NodeJS.Timeout | undefined;
  let watcher: FSWatcher | undefined;
  try {
    watcher = watch(logDir, { recursive: true }, () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => void refresh().catch(report), DEBOUNCE_MS);
    });
    watcher.on('error', report);
  } catch {
    // The folder may not exist yet; the scan below covers it.
  }
  const scan = setInterval(() => void refresh().catch(report), SCAN_MS);
  scan.unref();

  const live: Live = {
    demo,
    port: config.port,
    history: () => history,
    marks,
    snapshot,
    settings: () => settings,
    records: (sessionId) => records.filter((r) => r.sessionId === sessionId && r.kind !== 'cancelled'),
    hookEvent: async (sessionId) => {
      const name = nameOf(sessionId);
      const outcome: HookOutcome = name === null ? 'no such session' : settings.hookRoute ? 'read early' : 'ignored, route off';
      receipts.hookReceived(sessionId, name, outcome);
      if (outcome === 'read early') await refresh();
      else broadcast();
    },
    statusLineEvent: (sessionId, report) => {
      receipts.statusLineReceived(sessionId, nameOf(sessionId), report);
      broadcast();
    },
    updateSettings: (patch) =>
      exclusive(async () => {
        const next = { ...settings, ...patch, ...(demo && DEMO_OFF) };
        // Switching the hook on, or changing M, starts afresh: a gap whose notify is then already due gets none, so a gap that closed
        // before the change gains no eligibility from it. Only a notify already pending for a gap still open is kept (see reconcile).
        if ((patch.notifyOn && !settings.notifyOn) || next.notifyBeforeMinutes !== settings.notifyBeforeMinutes) next.notifyOnSince = Date.now();
        await saveSettings(homeDir, next);
        settings = next;
        await reconcile();
        broadcast();
        return settings;
      }),
    reportNotice: delivery.reportNotice,
    reportAlert: delivery.reportAlert,
    windowsStatus: () => windows.status(),
    cancel: (sessionId) =>
      exclusive(async () => {
        const p = [...pending.values()].find((x) => x.sessionId === sessionId);
        if (!p) return false;
        clear(keyOf(p.sessionId, p.awayStart));
        await record({ kind: 'cancelled', sessionId: p.sessionId, awayStart: p.awayStart, dueAt: p.dueAt, delivered: null, tabOpen: null });
        broadcast();
        return true;
      }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: async () => {
      isClosed = true;
      watcher?.close();
      clearInterval(scan);
      clearTimeout(debounce);
      for (const key of [...pending.keys()]) clear(key);
      // A fire still on its way is written now, synchronously so it is in the log when close returns: once pushed it
      // is never lost, and never listed missed at the next start. A fire landed earlier is already done: one record each.
      delivery.stop((flight) => {
        try {
          appendHookRecordSync(homeDir, stamp({ kind: 'fired', ...flight.fire, delivered: false, tabOpen: flight.tabOpen, channel: null, reasons: flight.reasons }));
        } catch (error) {
          report(error);
        }
      });
      listeners.clear();
      receipts.clear();
      await chain;
    },
  };
  return live;
}

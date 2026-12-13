// The live side of the server: reads the transcripts again when they change, keeps each session's notify timer,
// and pushes state to the open tabs. Parsing and card building are the same functions the history uses (spec 26).
import { watch, type FSWatcher } from 'node:fs';
import { buildGate, buildLiveCards, buildNotice, wakeCostsOf, type Channel, type Gate, type HookRecord, type LiveCard, type Notice } from '../core/live';
import { awayGapRequests, dueTime } from '../core/hook';
import { MINUTE } from '../core/keepWarm';
import { closedAwayGaps, replayHistory } from '../core/replay';
import type { SessionView } from '../core/sessions';
import { noticeText } from '../ui/lib/format';
import type { Config } from './config';
import { clickTarget } from './clickTarget';
import { loadHistory, scanSignature, type History } from './history';
import { narrowHomeFolder } from './homeFolder';
import { appendHookRecord, appendHookRecordSync, loadHookLog } from './hookLog';
import { loadSettings, saveSettings, type LiveSettings, type SettingsPatch } from './liveSettings';
import { createWindowsChannel, type Attempt, type RunPowerShell, type WindowsStatus } from './windowsNotify';

const SCAN_MS = 5000;
const DEBOUNCE_MS = 50;
/** The replay gate is rebuilt at most this often, however many away gaps finish (Behaviour 33). */
const GATE_EVERY_MS = MINUTE;
/** How long a fired notify waits for its open tabs to report whether they showed it. */
const REPORT_WAIT_MS = 3000;

const NO_TAB: Attempt = { ok: false, reason: 'no tab open' };
const NOT_SHOWN: Attempt = { ok: false, reason: 'the tab did not show it' };

export interface LiveSnapshot {
  logDir: string;
  found: boolean;
  now: number;
  cards: LiveCard[];
  settings: LiveSettings;
}

type LiveEvent = { type: 'live'; snapshot: LiveSnapshot } | { type: 'notify'; notice: Notice };

export interface Live {
  /** The port the hook snippet posts to: the configured one until the server listens, then the one it bound (a configured 0 is chosen by the system). */
  port: number;
  history: () => History;
  snapshot: () => LiveSnapshot;
  settings: () => LiveSettings;
  /** Fired and missed notifies of one session, for its timeline. */
  records: (sessionId: string) => HookRecord[];
  /** A Claude Code hook event: reads the named session early when the hook route is on; anything else is ignored. */
  hookEvent: (sessionId: string) => Promise<void>;
  updateSettings: (patch: SettingsPatch) => Promise<LiveSettings>;
  /** A tab's report of whether it showed the notification just fired for the session; resolves once the fire is recorded. */
  reportNotice: (sessionId: string, shown: boolean) => Promise<void>;
  /** Whether Windows notifications can be sent from here, and what has been written for them. */
  windowsStatus: () => Promise<WindowsStatus>;
  /** Cancels the session's pending notify for its current away gap; false when none is pending. */
  cancel: (sessionId: string) => Promise<boolean>;
  subscribe: (listener: (event: LiveEvent) => void) => () => void;
  close: () => void;
}

interface Pending {
  sessionId: string;
  awayStart: number;
  dueAt: number;
  timer: NodeJS.Timeout;
}

/** A fired notify waiting for its open tabs: settled when one shows it, when all say they did not, or when the wait ends. */
interface Awaiting {
  tabs: number;
  reports: number;
  settle: (attempt: Attempt) => void;
}

/** A fired notify on its way through the channels; recorded once, by whoever gets there first (a channel, or the server stopping). */
interface Flight {
  entry: Omit<Pending, 'timer'>;
  tabOpen: boolean;
  reasons: Partial<Record<Channel, string>>;
  done: boolean;
}

const keyOf = (sessionId: string, awayStart: number): string => `${sessionId}:${awayStart}`;
const report = (error: unknown): void => console.error('cachewise live:', error);

export async function startLive(config: Config, runPowerShell?: RunPowerShell): Promise<Live> {
  const { logDir, homeDir } = config;
  await narrowHomeFolder(homeDir);
  let settings = await loadSettings(homeDir);
  const records = await loadHookLog(homeDir);
  // At most one record per away gap, whatever its kind.
  const recorded = new Set(records.map((r) => keyOf(r.sessionId, r.awayStart)));
  const pending = new Map<string, Pending>();
  const windows = createWindowsChannel(runPowerShell);
  const awaiting = new Map<string, Awaiting>();
  const flights = new Map<Flight, Promise<void>>();
  /** The away gap start of the Windows notification each session has standing, so closing the gap can remove it. */
  const standing = new Map<string, number>();
  const listeners = new Set<(event: LiveEvent) => void>();
  let signature = await scanSignature(logDir);
  let history = await loadHistory(logDir, homeDir);
  let gate: Gate | null = null;
  let gateAt = 0;
  let gateTimer: NodeJS.Timeout | undefined;
  let chain: Promise<unknown> = Promise.resolve();

  /** Runs one change of live state at a time: reloads, settings, cancels and fires all touch the same timers. */
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn);
    chain = run.catch(() => undefined);
    return run;
  };

  function currentGate(): Gate {
    const closed = closedAwayGaps(history.sessions);
    const dueAt = gateAt + GATE_EVERY_MS;
    const now = Date.now();
    if (!gate || (closed.length !== gate.closed && now >= dueAt)) {
      gate = buildGate(replayHistory(history.sessions, history.prices), closed);
      gateAt = now;
    } else if (closed.length !== gate.closed && !gateTimer) {
      // An away gap that finished inside the minute is picked up when it ends, not dropped.
      gateTimer = setTimeout(() => {
        gateTimer = undefined;
        broadcast();
      }, dueAt - now);
      gateTimer.unref();
    }
    return gate;
  }

  function snapshot(): LiveSnapshot {
    const notifyDue = Object.fromEntries([...pending.values()].map((p) => [p.sessionId, p.dueAt]));
    const cards = buildLiveCards(history.sessions, history.activity, { now: Date.now(), gate: currentGate, notifyDue });
    return { logDir, found: history.found, now: Date.now(), cards, settings };
  }

  function emit(event: LiveEvent): void {
    for (const listener of listeners) listener(event);
  }

  function broadcast(): void {
    if (listeners.size > 0) emit({ type: 'live', snapshot: snapshot() });
  }

  /** Stamps a record and marks its away gap recorded; the caller writes it to the hook log. */
  function stamp(entry: Omit<HookRecord, 'at' | 'wakeNow' | 'wakeCold'>): HookRecord {
    const session = history.sessions.find((s) => s.id === entry.sessionId);
    const wake = session && wakeCostsOf(session);
    const full: HookRecord = { ...entry, at: Date.now(), wakeNow: wake?.now ?? null, wakeCold: wake?.cold ?? null };
    recorded.add(keyOf(entry.sessionId, entry.awayStart));
    records.push(full);
    return full;
  }

  async function record(entry: Omit<HookRecord, 'at' | 'wakeNow' | 'wakeCold'>): Promise<void> {
    await appendHookRecord(homeDir, stamp(entry));
  }

  function clear(key: string): void {
    const p = pending.get(key);
    if (p) clearTimeout(p.timer);
    pending.delete(key);
  }

  /** Brings the pending notifies in line with the transcripts and settings: arms, re-arms, cancels, and records misses. */
  async function reconcile(): Promise<void> {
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
    for (const [key, w] of wanted) {
      if (pending.has(key)) continue;
      const timer = setTimeout(() => void fire(key, w.dueAt).catch(report), Math.max(0, w.dueAt - Date.now()));
      timer.unref();
      pending.set(key, { ...w, timer });
    }
  }

  /** The notification goes to open tabs; the first to show it settles the attempt, as do all of them failing or the wait running out. */
  function tryBrowser(notice: Notice): Promise<Attempt> {
    const tabs = listeners.size;
    if (tabs === 0) return Promise.resolve(NO_TAB);
    return new Promise((resolve) => {
      const timer = setTimeout(() => settle(NOT_SHOWN), REPORT_WAIT_MS);
      timer.unref();
      const settle = (attempt: Attempt): void => {
        clearTimeout(timer);
        if (awaiting.get(notice.sessionId) === a) awaiting.delete(notice.sessionId);
        resolve(attempt);
      };
      const a: Awaiting = { tabs, reports: 0, settle };
      awaiting.set(notice.sessionId, a);
      emit({ type: 'notify', notice });
    });
  }

  async function tryWindows(notice: Notice, session: SessionView): Promise<Attempt> {
    const { title, body } = noticeText(notice);
    return windows.send({ sessionId: session.id, title, body, launch: await clickTarget(session, logDir, live.port) });
  }

  /** Records the flight once, as delivered by `channel` or, with none, as not delivered. */
  function land(flight: Flight, channel: Channel | null): Promise<void> {
    return exclusive(async () => {
      if (flight.done) return;
      flight.done = true;
      flights.delete(flight);
      if (channel === 'windows') standing.set(flight.entry.sessionId, flight.entry.awayStart);
      await record({ kind: 'fired', ...flight.entry, delivered: channel !== null, tabOpen: flight.tabOpen, channel, ...(channel === null && { reasons: flight.reasons }) });
      broadcast();
    });
  }

  /** The selected channel tries, then the other, once each (Behaviour 15). */
  async function deliver(flight: Flight, notice: Notice, session: SessionView): Promise<void> {
    const order: Channel[] = settings.notifyChannel === 'windows' ? ['windows', 'browser'] : ['browser', 'windows'];
    for (const channel of order) {
      if (flight.done) return;
      const attempt = await (channel === 'browser' ? tryBrowser(notice) : tryWindows(notice, session));
      if (attempt.ok) return land(flight, channel);
      flight.reasons[channel] = attempt.reason;
    }
    await land(flight, null);
  }

  /** Removes the Windows notification of each session whose away gap has closed; tried once, and a failure touches nothing else (Failure 34). */
  function removeStanding(): void {
    for (const [sessionId, awayStart] of standing) {
      const gap = history.sessions.find((s) => s.id === sessionId)?.awayGaps.find((g) => g.start === awayStart);
      if (!gap || gap.end === null) continue;
      standing.delete(sessionId);
      void windows.remove(sessionId).catch(() => undefined);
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
        const flight: Flight = { entry, tabOpen, reasons: {}, done: false };
        const run = deliver(flight, notice, session).catch(report);
        flights.set(flight, run);
        void run.finally(() => flights.delete(flight));
      }
      broadcast();
    });
  }

  async function reload(): Promise<void> {
    const next = await scanSignature(logDir);
    if (next === signature) return;
    history = await loadHistory(logDir, homeDir);
    // Only after the load: a reload that throws is tried again at the next scan.
    signature = next;
    await reconcile();
    removeStanding();
  }

  function refresh(): Promise<void> {
    return exclusive(reload).then(broadcast);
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
    port: config.port,
    history: () => history,
    snapshot,
    settings: () => settings,
    records: (sessionId) => records.filter((r) => r.sessionId === sessionId && r.kind !== 'cancelled'),
    hookEvent: async (sessionId) => {
      if (!settings.hookRoute || !history.sessions.some((s) => s.id === sessionId)) return;
      await refresh();
    },
    updateSettings: (patch) =>
      exclusive(async () => {
        const next = { ...settings, ...patch };
        // Switching the hook on, or changing M, starts afresh: a gap whose notify is then already due gets none, so a gap that closed
        // before the change gains no eligibility from it. Only a notify already pending for a gap still open is kept (see reconcile).
        if ((patch.notifyOn && !settings.notifyOn) || next.notifyBeforeMinutes !== settings.notifyBeforeMinutes) next.notifyOnSince = Date.now();
        await saveSettings(homeDir, next);
        settings = next;
        await reconcile();
        broadcast();
        return settings;
      }),
    reportNotice: async (sessionId, shown) => {
      const a = awaiting.get(sessionId);
      if (!a) return;
      a.reports += 1;
      if (!shown && a.reports < a.tabs) return;
      a.settle(shown ? { ok: true } : NOT_SHOWN);
      // Resolves once the fire is recorded; a late report finds nothing waiting and changes nothing (Failure 33).
      await Promise.all([...flights].filter(([f]) => f.entry.sessionId === sessionId).map(([, run]) => run));
    },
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
    close: () => {
      watcher?.close();
      clearInterval(scan);
      clearTimeout(debounce);
      clearTimeout(gateTimer);
      for (const key of [...pending.keys()]) clear(key);
      // A fire still on its way is written now, synchronously so it is in the log when close returns: once pushed it
      // is never lost, and never listed missed at the next start. A fire landed earlier is already done: one record each.
      for (const flight of flights.keys()) {
        flight.done = true;
        try {
          appendHookRecordSync(homeDir, stamp({ kind: 'fired', ...flight.entry, delivered: false, tabOpen: flight.tabOpen, channel: null, reasons: flight.reasons }));
        } catch (error) {
          report(error);
        }
      }
      for (const a of [...awaiting.values()]) a.settle(NOT_SHOWN);
      flights.clear();
      awaiting.clear();
      listeners.clear();
    },
  };
  return live;
}

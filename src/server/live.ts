// The live side of the server: reads the transcripts again when they change, keeps each session's notify timer,
// and pushes state to the open tabs. Parsing and card building are the same functions the history uses (spec 26).
import { watch, type FSWatcher } from 'node:fs';
import { buildGate, buildLiveCards, buildNotice, wakeCostsOf, type Gate, type HookRecord, type LiveCard, type Notice } from '../core/live';
import { awayGapRequests, dueTime } from '../core/hook';
import { MINUTE } from '../core/keepWarm';
import { closedAwayGaps, replayHistory } from '../core/replay';
import type { Config } from './config';
import { loadHistory, scanSignature, type History } from './history';
import { narrowHomeFolder } from './homeFolder';
import { appendHookRecord, appendHookRecordSync, loadHookLog } from './hookLog';
import { loadSettings, saveSettings, type LiveSettings, type SettingsPatch } from './liveSettings';

const SCAN_MS = 5000;
const DEBOUNCE_MS = 50;
/** The replay gate is rebuilt at most this often, however many away gaps finish (Behaviour 33). */
const GATE_EVERY_MS = MINUTE;
/** How long a fired notify waits for its open tabs to report whether they showed it. */
const REPORT_WAIT_MS = 3000;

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

/** A fired notify waiting for its tabs: it is recorded when one shows it, when all say they did not, or when the wait ends. */
interface Awaiting {
  pending: Omit<Pending, 'timer'>;
  tabs: number;
  reports: number;
  timer: NodeJS.Timeout;
}

const keyOf = (sessionId: string, awayStart: number): string => `${sessionId}:${awayStart}`;
const report = (error: unknown): void => console.error('cachewise live:', error);

export async function startLive(config: Config): Promise<Live> {
  const { logDir, homeDir } = config;
  await narrowHomeFolder(homeDir);
  let settings = await loadSettings(homeDir);
  const records = await loadHookLog(homeDir);
  // At most one record per away gap, whatever its kind.
  const recorded = new Set(records.map((r) => keyOf(r.sessionId, r.awayStart)));
  const pending = new Map<string, Pending>();
  const awaiting = new Map<string, Awaiting>();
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

  function recordFired(a: Awaiting, delivered: boolean): Promise<void> {
    return exclusive(async () => {
      if (awaiting.get(a.pending.sessionId) !== a) return;
      clearTimeout(a.timer);
      awaiting.delete(a.pending.sessionId);
      await record({ kind: 'fired', ...a.pending, delivered, tabOpen: a.tabs > 0 });
      broadcast();
    });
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
      const tabs = listeners.size;
      if (tabs === 0 || !notice) {
        await record({ kind: 'fired', ...entry, delivered: false, tabOpen: tabs > 0 });
      } else {
        const a: Awaiting = { pending: entry, tabs, reports: 0, timer: setTimeout(() => void recordFired(a, false).catch(report), REPORT_WAIT_MS) };
        a.timer.unref();
        awaiting.set(p.sessionId, a);
        emit({ type: 'notify', notice });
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

  return {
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
      if (shown || a.reports >= a.tabs) await recordFired(a, shown);
    },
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
      // A fire still waiting for its tabs is written now, synchronously so it is in the log when close returns: once pushed it
      // is never lost, and never listed missed at the next start. A fire reported earlier is already out of `awaiting`: one record each.
      for (const a of awaiting.values()) {
        clearTimeout(a.timer);
        try {
          appendHookRecordSync(homeDir, stamp({ kind: 'fired', ...a.pending, delivered: false, tabOpen: true }));
        } catch (error) {
          report(error);
        }
      }
      awaiting.clear();
      listeners.clear();
    },
  };
}

import { Hono } from 'hono';
import { addMoney, NO_MONEY, type Money, type PriceFile } from '../core/pricing';
import { continueSessionOf, type ContinueSession } from '../core/continue';
import type { Mark, MarksResponse } from '../core/marks';
import { DEFAULT_MINUTES, replayHook, type HookReplay } from '../core/hook';
import { replayHistory, type ReplayResult } from '../core/replay';
import { leftBehindOf, type LeftBehind } from '../core/leftBehind';
import { findAlertRewrites, totalRewrites, type RewriteTotals } from '../core/rewrites';
import { coldSince, type HookRecord, lastOf } from '../core/live';
import { weekOf, type Week } from '../core/week';
import { addCostInputs, NO_INPUTS, sessionRequests, type CostInputs, type ForkSource, type SessionView } from '../core/sessions';
import type { History, ParseReport } from './history';
import type { Live } from './live';
import { liveRoutes } from './liveRoutes';
import { createMarks, parseMarksRequest } from './marks';

export interface SessionSummary {
  id: string;
  project: string;
  /** The project's working folder; null: the log records none. */
  projectPath: string | null;
  /** The session's title, null when its log has none; the screens name it from this (Behaviour 52). */
  title: string | null;
  /** null: no timestamped entry in the log. */
  startTs: number | null;
  /** Where the session was forked from, for its name's hover; null for a session that is no fork. */
  forkedFrom: ForkSource | null;
  /** When the session's own last request was made; absent: the session has none. */
  lastTs?: number;
  /** When the last request's window ended, for Live's list of recent sessions; null: the session has no request. */
  coldSince: number | null;
  requestCount: number;
  subagentCount: number;
  cost: Money;
  /** Requests whose model has no price; left out of the cost. */
  unpriced: number;
  /** Own cost, so the hover can show the roll-up. */
  ownCost: Money;
  checkedDates: string[];
  /** The priced request count, token totals and prices behind the cost, for its hover. */
  inputs: CostInputs;
  /** What the person set on the session; absent when nothing is set. */
  marks?: Mark;
}

export interface SessionsResponse {
  logDir: string;
  found: boolean;
  sessions: SessionSummary[];
  totals: { cost: Money; unpriced: number; inputs: CostInputs; rewrites: RewriteTotals };
}

/** The cards of Continue: every session with a request of its own, in no order; the browser sorts them against its own clock. */
export interface ContinueResponse {
  logDir: string;
  found: boolean;
  sessions: ContinueSession[];
}

/** A session with the fired and missed notifies of its timeline (Behaviour 31). */
export type SessionDetailResponse = SessionView & { notifies: HookRecord[] };

export interface ReplayResponse {
  logDir: string;
  found: boolean;
  /** With the caches of finished conversations, added to each answer: which sessions have ended depends on the time of asking. */
  replay: ReplayResult & { leftBehind: LeftBehind };
}

export interface WeekResponse {
  logDir: string;
  found: boolean;
  week: Week;
}

export interface SettingsResponse {
  logDir: string;
  homeDir: string;
  found: boolean;
  prices: PriceFile;
  report: ParseReport;
  filesTotal: number;
  filesRead: number;
  /** The hook replay, of which Settings shows the current M's row. */
  hook: HookReplay;
  /** How many rewrites in the loaded logs would have sent a rewrite alert. */
  alertCount: number;
  /** Whether cachewise runs on native Windows, where the home folder is private through the user profile and not through file modes. */
  isWindows: boolean;
}

function summarise(s: SessionView, marks: Mark | undefined): SessionSummary {
  const last = lastOf(s.timelines);
  const own = (field: keyof Money) => s.cost[field] - s.subagents.reduce((sum, r) => sum + r.cost[field], 0);
  return {
    id: s.id,
    project: s.project,
    projectPath: s.projectPath,
    title: s.title,
    startTs: s.startTs,
    forkedFrom: s.forkedFrom,
    ...(last && { lastTs: last.ts }),
    coldSince: coldSince(s),
    requestCount: s.requestCount,
    subagentCount: s.subagents.length,
    cost: s.cost,
    unpriced: s.unpriced,
    ownCost: { point: own('point'), low: own('low'), high: own('high') },
    checkedDates: [...new Set(Object.values(s.prices).map((p) => p.checked))].sort(),
    inputs: s.inputs,
    ...(marks && { marks }),
  };
}

/** With `live`, the history is the one it keeps current; without, the one given, which never changes. */
export function createApp(initial: History, homeDir: string, live?: Live): Hono {
  const app = new Hono();
  const current = (): History => live?.history() ?? initial;
  const marks = live?.marks ?? createMarks(homeDir);
  // The replay walks every timeline five times: kept until the history it was taken from is replaced.
  let replay: { of: History; result: ReplayResult } | undefined;
  if (live) app.route('/api', liveRoutes(live));
  // Not cached: whether an open gap's due time has come depends on the clock.
  const hookReplay = (history: History): HookReplay =>
    replayHook(history.sessions, live?.settings().notifyBeforeMinutes ?? DEFAULT_MINUTES, Date.now());

  app.get('/api/sessions', async (c) => {
    await marks.ready;
    const sessions = current().sessions.map((s) => summarise(s, marks.get(s.id)));
    const totals = {
      cost: sessions.reduce((sum, s) => addMoney(sum, s.cost), NO_MONEY),
      unpriced: sessions.reduce((sum, s) => sum + s.unpriced, 0),
      inputs: sessions.reduce((sum, s) => addCostInputs(sum, s.inputs), NO_INPUTS),
      rewrites: totalRewrites(current().sessions.flatMap(sessionRequests), current().sessions.flatMap((s) => [...s.compactionCalls, ...s.subagents.flatMap((run) => run.compactionCalls)]).map((e) => e.call)),
    };
    const body: SessionsResponse = { logDir: current().logDir, found: current().found, sessions, totals };
    return c.json(body);
  });

  app.get('/api/continue', async (c) => {
    await marks.ready;
    const history = current();
    const withMarks = (s: ContinueSession): ContinueSession => {
      const own = marks.get(s.id);
      return own ? { ...s, marks: own } : s;
    };
    const body: ContinueResponse = { logDir: history.logDir, found: history.found, sessions: history.sessions.flatMap((s) => continueSessionOf(s) ?? []).map(withMarks) };
    return c.json(body);
  });

  // The one route that changes marks. Host and origin are refused ahead of it (start.ts); the shape is checked here, then the ids the history holds are kept.
  app.put('/api/marks', async (c) => {
    const request = parseMarksRequest(await c.req.json().catch(() => null));
    if (!request) return c.json({ error: 'not a marks change' }, 400);
    const known = new Set(current().sessions.map((s) => s.id));
    const changed = await marks.change(request, (id) => known.has(id));
    if (!changed) return c.json({ error: 'no known session' }, 404);
    const body: MarksResponse = { marks: changed };
    return c.json(body);
  });

  app.get('/api/sessions/:id', (c) => {
    const session = current().sessions.find((s) => s.id === c.req.param('id'));
    if (!session) return c.json({ error: 'session not found' }, 404);
    const body: SessionDetailResponse = { ...session, notifies: live?.records(session.id) ?? [] };
    return c.json(body);
  });

  app.get('/api/replay', (c) => {
    const history = current();
    if (replay?.of !== history) replay = { of: history, result: replayHistory(history.sessions, history.prices) };
    // Which sessions have ended depends on the clock, so this part is not kept with the replay.
    const leftBehind = leftBehindOf(history.sessions, Date.now());
    const body: ReplayResponse = { logDir: history.logDir, found: history.found, replay: { ...replay.result, leftBehind } };
    return c.json(body);
  });

  app.get('/api/week', (c) => {
    const history = current();
    const body: WeekResponse = { logDir: history.logDir, found: history.found, week: weekOf(history.sessions, Date.now()) };
    return c.json(body);
  });

  app.get('/api/settings', (c) => {
    const history = current();
    const body: SettingsResponse = {
      logDir: history.logDir,
      homeDir,
      found: history.found,
      prices: history.prices,
      report: history.report,
      filesTotal: history.filesTotal,
      filesRead: history.filesRead,
      hook: hookReplay(history),
      alertCount: findAlertRewrites(history.sessions).length,
      isWindows: process.platform === 'win32',
    };
    return c.json(body);
  });

  return app;
}

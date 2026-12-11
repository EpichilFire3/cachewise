import { Hono } from 'hono';
import { addMoney, NO_MONEY, type Money, type PriceFile } from '../core/pricing';
import { replayHistory, type ReplayResult } from '../core/replay';
import type { HookRecord } from '../core/live';
import { addCostInputs, costInputs, NO_INPUTS, type CostInputs, type SessionView } from '../core/sessions';
import type { History, ParseReport } from './history';
import type { Live } from './live';
import { liveRoutes } from './liveRoutes';

export interface SessionSummary {
  id: string;
  project: string;
  /** The session's title, null when its log has none; the screens name it from this (Behaviour 52). */
  title?: string | null;
  /** null: no timestamped entry in the log. */
  startTs: number | null;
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
}

export interface SessionsResponse {
  logDir: string;
  found: boolean;
  sessions: SessionSummary[];
  totals: { cost: Money; unpriced: number; inputs: CostInputs };
}

/** A session with the fired and missed notifies of its timeline (Behaviour 31). */
export type SessionDetailResponse = SessionView & { notifies: HookRecord[] };

export interface ReplayResponse {
  logDir: string;
  found: boolean;
  replay: ReplayResult;
}

export interface SettingsResponse {
  logDir: string;
  homeDir: string;
  found: boolean;
  prices: PriceFile;
  report: ParseReport;
  filesTotal: number;
  filesRead: number;
}

function summarise(s: SessionView): SessionSummary {
  const own = (field: keyof Money) => s.cost[field] - s.subagents.reduce((sum, r) => sum + r.cost[field], 0);
  return {
    id: s.id,
    project: s.project,
    title: s.title ?? null,
    startTs: s.startTs,
    requestCount: s.requestCount,
    subagentCount: s.subagents.length,
    cost: s.cost,
    unpriced: s.unpriced,
    ownCost: { point: own('point'), low: own('low'), high: own('high') },
    checkedDates: [...new Set(Object.values(s.prices).map((p) => p.checked))].sort(),
    inputs: costInputs([...s.timelines, ...s.subagents.flatMap((r) => r.timelines)].flatMap((t) => t.requests), s.prices),
  };
}

/** With `live`, the history is the one it keeps current; without, the one given, which never changes. */
export function createApp(initial: History, homeDir: string, live?: Live): Hono {
  const app = new Hono();
  const current = (): History => live?.history() ?? initial;
  // The replay walks every timeline five times: kept until the history it was taken from is replaced.
  let replay: { of: History; result: ReplayResult } | undefined;
  if (live) app.route('/api', liveRoutes(live));

  app.get('/api/sessions', (c) => {
    const sessions = current().sessions.map(summarise);
    const totals = {
      cost: sessions.reduce((sum, s) => addMoney(sum, s.cost), NO_MONEY),
      unpriced: sessions.reduce((sum, s) => sum + s.unpriced, 0),
      inputs: sessions.reduce((sum, s) => addCostInputs(sum, s.inputs), NO_INPUTS),
    };
    const body: SessionsResponse = { logDir: current().logDir, found: current().found, sessions, totals };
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
    const body: ReplayResponse = { logDir: history.logDir, found: history.found, replay: replay.result };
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
    };
    return c.json(body);
  });

  return app;
}

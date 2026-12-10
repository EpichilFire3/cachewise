import { Hono } from 'hono';
import { addMoney, NO_MONEY, type Money, type PriceFile } from '../core/pricing';
import { replayHistory, type ReplayResult } from '../core/replay';
import { addCostInputs, costInputs, NO_INPUTS, type CostInputs, type SessionView } from '../core/sessions';
import type { History, ParseReport } from './history';

export interface SessionSummary {
  id: string;
  project: string;
  startTs: number;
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

export function createApp(history: History, homeDir: string): Hono {
  const app = new Hono();
  // The history never changes after load, and the replay walks every timeline five times.
  let replay: ReplayResult | undefined;

  app.get('/api/sessions', (c) => {
    const sessions = history.sessions.map(summarise);
    const totals = {
      cost: sessions.reduce((sum, s) => addMoney(sum, s.cost), NO_MONEY),
      unpriced: sessions.reduce((sum, s) => sum + s.unpriced, 0),
      inputs: sessions.reduce((sum, s) => addCostInputs(sum, s.inputs), NO_INPUTS),
    };
    const body: SessionsResponse = { logDir: history.logDir, found: history.found, sessions, totals };
    return c.json(body);
  });

  app.get('/api/sessions/:id', (c) => {
    const session = history.sessions.find((s) => s.id === c.req.param('id'));
    return session ? c.json(session) : c.json({ error: 'session not found' }, 404);
  });

  app.get('/api/replay', (c) => {
    replay ??= replayHistory(history.sessions, history.prices);
    const body: ReplayResponse = { logDir: history.logDir, found: history.found, replay };
    return c.json(body);
  });

  app.get('/api/settings', (c) => {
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

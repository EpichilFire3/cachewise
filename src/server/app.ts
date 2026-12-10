import { Hono } from 'hono';
import type { Money, PriceFile } from '../core/pricing';
import type { SessionView } from '../core/sessions';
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
}

export interface SessionsResponse {
  logDir: string;
  found: boolean;
  sessions: SessionSummary[];
  totals: { cost: Money; unpriced: number };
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
  };
}

export function createApp(history: History, homeDir: string): Hono {
  const app = new Hono();

  app.get('/api/sessions', (c) => {
    const sessions = history.sessions.map(summarise);
    const totals = sessions.reduce(
      (t, s) => ({ cost: { point: t.cost.point + s.cost.point, low: t.cost.low + s.cost.low, high: t.cost.high + s.cost.high }, unpriced: t.unpriced + s.unpriced }),
      { cost: { point: 0, low: 0, high: 0 }, unpriced: 0 },
    );
    const body: SessionsResponse = { logDir: history.logDir, found: history.found, sessions, totals };
    return c.json(body);
  });

  app.get('/api/sessions/:id', (c) => {
    const session = history.sessions.find((s) => s.id === c.req.param('id'));
    return session ? c.json(session) : c.json({ error: 'session not found' }, 404);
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

import { NO_INPUTS } from '../core/sessions';
import type { SessionsResponse, SessionSummary } from '../server/app';
import { HOUR, T0 } from './jsonl';
import { NO_REWRITES } from './rewriteTotalsFixtures';

// What GET /api/sessions serves for a long Sessions table, for the capped-list tests (ui-revision Behaviour 20,
// Failure 33 and 34). Session k (1 to n) is "Session kk" of project proj-kk, started k hours after T0, with k
// requests, k subagent runs and a cost of k: every field a column can sort by rises with k, so any column
// orders the sessions the same way and the direction alone decides which one a cap leaves out (ledger Ruling
// 2). The server lists them in another order (k x 7 mod n), so a screen that caps without sorting leaves out
// another session.

export function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

function summary(k: number): SessionSummary {
  const cost = { point: k, low: k, high: k };
  return {
    id: `sess-${pad(k, 2)}`,
    project: `proj-${pad(k, 2)}`,
    projectPath: null,
    title: `Session ${pad(k, 2)}`,
    startTs: T0 + k * HOUR,
    forkedFrom: null,
    coldSince: null,
    requestCount: k,
    subagentCount: k,
    cost,
    unpriced: 0,
    ownCost: cost,
    checkedDates: ['2026-11-30'],
    inputs: NO_INPUTS,
  };
}

/** The n sessions, listed k x 7 mod n; n is 50 or 51, both prime to 7, so every session is listed once. */
export function sessionsOf(count: number): SessionsResponse {
  return {
    logDir: '/logs',
    found: true,
    sessions: Array.from({ length: count }, (_, i) => summary(((i * 7) % count) + 1)),
    totals: { cost: { point: 0, low: 0, high: 0 }, unpriced: 0, inputs: NO_INPUTS, rewrites: NO_REWRITES },
  };
}

/** The 51 session titles as the shown text reads them, lower case. */
export const TITLES = Array.from({ length: 51 }, (_, i) => `session ${pad(i + 1, 2)}`);

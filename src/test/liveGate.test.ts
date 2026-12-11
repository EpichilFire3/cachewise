import { describe, expect, it } from 'vitest';
import { buildGate } from '../core/live';
import { replayHistory, type PolicyId, type ReplayResult } from '../core/replay';
import type { ClosedAway } from '../core/replayCharts';
import { HOUR, T0 } from './jsonl';
import { MIN, PREFIX, PRICES, req, session } from './replayFixtures';

// Spec Behaviour 34 and Failure 45: advice only when smart keep-warm's replayed total is below the
// cheapest of all 5-minute, all 1-hour and fixed 4.5-minute pings, and the history holds at least
// 30 non-busy away gaps. The replay is a real one whose totals are set to the literals below.

function baseReplay(): ReplayResult {
  return replayHistory([session([req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + 10 * MIN, { read: PREFIX })])], PRICES);
}

function withTotals(result: ReplayResult, totals: Partial<Record<PolicyId, number>>): ReplayResult {
  return {
    ...result,
    policies: result.policies.map((p) => {
      const value = totals[p.id];
      return value === undefined ? p : { ...p, total: { point: value, low: value, high: value } };
    }),
  };
}

function nonBusy(count: number): ClosedAway[] {
  return Array.from({ length: count }, (_, k) => ({ end: T0 + (k + 1) * HOUR, durationMs: (k + 1) * MIN, busy: false }));
}

const BUSY: ClosedAway = { end: T0 + 100 * HOUR, durationMs: 15 * MIN, busy: true };

// Fixed policies: all 5-minute 0.40, all 1-hour 0.30 (the cheapest), fixed pings 0.35.
const FIXED = { all5m: 0.4, all1h: 0.3, fixedPings: 0.35 };

describe('buildGate', () => {
  const rows: { name: string; totals: Partial<Record<PolicyId, number>>; closed: ClosedAway[]; advised: boolean }[] = [
    { name: 'smart is below the cheapest fixed policy with 30 non-busy away gaps', totals: { ...FIXED, actual: 0.5, smartKeepWarm: 0.2 }, closed: nonBusy(30), advised: true },
    { name: 'smart is below the cheapest fixed policy with 29 non-busy away gaps', totals: { ...FIXED, actual: 0.5, smartKeepWarm: 0.2 }, closed: nonBusy(29), advised: false },
    { name: 'the 30th closed away gap is busy', totals: { ...FIXED, actual: 0.5, smartKeepWarm: 0.2 }, closed: [...nonBusy(29), BUSY], advised: false },
    { name: 'smart equals the cheapest fixed policy', totals: { ...FIXED, actual: 0.5, smartKeepWarm: 0.3 }, closed: nonBusy(30), advised: false },
    { name: 'smart beats two fixed policies but not all 1-hour', totals: { ...FIXED, actual: 0.5, smartKeepWarm: 0.32 }, closed: nonBusy(30), advised: false },
    { name: 'smart is below every fixed policy but above actual', totals: { ...FIXED, actual: 0.1, smartKeepWarm: 0.2 }, closed: nonBusy(30), advised: true },
  ];

  it.each(rows)('gives advice $advised when $name', ({ totals, closed, advised }) => {
    const gate = buildGate(withTotals(baseReplay(), totals), closed);

    expect(gate.advised).toBe(advised);
  });

  // Behaviour 33: P comes from the non-busy away-gap history; the Gate keeps it ascending.
  it('keeps the closed non-busy away-gap durations in ascending order as the history', () => {
    const closed: ClosedAway[] = [
      { end: T0 + HOUR, durationMs: 20 * MIN, busy: false },
      { end: T0 + 2 * HOUR, durationMs: 5 * MIN, busy: true },
      { end: T0 + 3 * HOUR, durationMs: 7 * MIN, busy: false },
      { end: T0 + 4 * HOUR, durationMs: 12 * MIN, busy: false },
    ];

    const gate = buildGate(baseReplay(), closed);

    expect(gate.history).toEqual([7 * MIN, 12 * MIN, 20 * MIN]);
  });
});

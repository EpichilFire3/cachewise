import { describe, expect, it } from 'vitest';
import { buildGate } from '../core/live';
import type { ClosedAway } from '../core/replayCharts';
import { HOUR, T0 } from './jsonl';
import { MIN } from './replayFixtures';

// Spec L1 Behaviour 10 (ticket #81): the gate is built from the closed away gaps alone, with no replay. Its
// history holds the breaks that are counted, which leaves out those with a background task running.

function nonBusy(count: number): ClosedAway[] {
  return Array.from({ length: count }, (_, k) => ({ end: T0 + (k + 1) * HOUR, durationMs: (k + 1) * MIN, busy: false }));
}

const BUSY: ClosedAway = { end: T0 + 100 * HOUR, durationMs: 15 * MIN, busy: true };

describe('buildGate', () => {
  it('does not count a busy 30th closed away gap', () => {
    const gate = buildGate([...nonBusy(29), BUSY]);

    expect(gate.history).toHaveLength(29);
  });

  // Behaviour 33: P comes from the non-busy away-gap history; the Gate keeps it ascending.
  it('keeps the closed non-busy away-gap durations in ascending order as the history', () => {
    const closed: ClosedAway[] = [
      { end: T0 + HOUR, durationMs: 20 * MIN, busy: false },
      { end: T0 + 2 * HOUR, durationMs: 5 * MIN, busy: true },
      { end: T0 + 3 * HOUR, durationMs: 7 * MIN, busy: false },
      { end: T0 + 4 * HOUR, durationMs: 12 * MIN, busy: false },
    ];

    const gate = buildGate(closed);

    expect(gate.history).toEqual([7 * MIN, 12 * MIN, 20 * MIN]);
  });
});

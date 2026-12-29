import { describe, expect, it } from 'vitest';
import { replay } from './replayFixtures';

// "What-if has no zone strip, no dot strip, no notify table, no build-up chart and no next-ping chart", and the answer
// carries no field that nothing reads.
describe('the replay answer', () => {
  it('carries none of the fields of the removed charts', () => {
    expect(Object.keys(replay()).filter((field) => ['charts', 'cumulative'].includes(field))).toEqual([]);
  });
});

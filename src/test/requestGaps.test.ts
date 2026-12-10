import { afterEach, describe, expect, it } from 'vitest';
import type { SettingsResponse } from '../server/app';
import { assistant, getJson, loadFixture, oneSession, onlySessionDetail, removeTempDirs, SEC, T0 } from './jsonl';

afterEach(removeTempDirs);

// Spec Failure 44 and Behaviour 20. In log order the requests are at T0, T0+20s, T0+10s:
// the third runs backwards, so its gap from the second is -10s, shown as 0 and counted once.
const outOfOrder = oneSession(
  assistant({ id: 'msg_1', at: T0 }),
  assistant({ id: 'msg_2', at: T0 + 20 * SEC }),
  assistant({ id: 'msg_3', at: T0 + 10 * SEC }),
);

describe('out-of-order request timestamps', () => {
  it('counts one negative request gap in the parse report', async () => {
    const loaded = await loadFixture(outOfOrder);

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect(body.report.negativeGaps).toBe(1);
  });

  it('shows a gap of zero on the request whose timestamp runs backwards in log order', async () => {
    const loaded = await loadFixture(outOfOrder);

    const body = await onlySessionDetail(loaded);

    const backwards = body.timelines.flatMap((t) => t.requests).find((r) => r.ts === T0 + 10 * SEC);
    expect({ prevTs: backwards?.prevTs, gapMs: backwards?.gapMs }).toEqual({ prevTs: T0 + 20 * SEC, gapMs: 0 });
  });

  it('lists the requests in time order', async () => {
    const loaded = await loadFixture(outOfOrder);

    const body = await onlySessionDetail(loaded);

    expect(body.timelines.flatMap((t) => t.requests).map((r) => r.ts)).toEqual([T0, T0 + 10 * SEC, T0 + 20 * SEC]);
  });
});

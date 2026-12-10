import { afterEach, describe, expect, it } from 'vitest';
import type { ReplayResponse } from '../server/app';
import { assistant, loadFixture, oneSession, removeTempDirs, SEC, T0 } from './jsonl';

afterEach(removeTempDirs);

// Spec Behaviour 13 and 14 through GET /api/replay, priced from the shipped price file:
// claude-sonnet-5-5 input 2 and output 10 per million, write 1h x2, read x0.1, unverified.
// msg_1: 1,000 x 2 + 100,000 x 2 x 2 + 1,000 x 10 = 412,000 -> 0.412
// msg_2: 100,000 x 2 x 0.1 + 500 x 10 = 25,000 -> 0.025
// total 0.437; unverified band 0.8x = 0.3496, 1.25x = 0.54625.
describe('GET /api/replay', () => {
  it('serves the actual total summed from the logged tokens at the shipped prices', async () => {
    const loaded = await loadFixture(
      oneSession(
        assistant({ id: 'msg_1', at: T0, model: 'claude-sonnet-5-5', usage: { input: 1_000, write1h: 100_000, output: 1_000 } }),
        assistant({ id: 'msg_2', at: T0 + 60 * SEC, model: 'claude-sonnet-5-5', usage: { read: 100_000, output: 500 } }),
      ),
    );

    const response = await loaded.app.request('/api/replay');

    const body = (await response.json()) as ReplayResponse;
    expect({ status: response.status, actual: body.replay.policies.find((p) => p.id === 'actual')?.total }).toEqual({
      status: 200,
      actual: { point: expect.closeTo(0.437, 9), low: expect.closeTo(0.3496, 9), high: expect.closeTo(0.54625, 9) },
    });
  });
});

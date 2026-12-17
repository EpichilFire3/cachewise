import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assistant, fixtureDirs, oneSession, T0 } from './jsonl';
import { closeRigs, LIVE_NOW, startRig } from './liveFixtures';
import { putStandIn, running } from './planUsageStandIn';

// Ticket #55 and spec Failure 48: "When it has not finished within 20 seconds: the process is stopped and Live says "plan usage did not
// answer within 20 s"". The 'exits 0 when stopped' stand-in prints a capture that parses and closes its output, then never finishes until
// the 20 s stop's SIGTERM, on which it exits 0. With the pipe already at its end, Node emits 'close' in the same step as 'exit', with code 0
// and the capture read: an answer that took 'close' then would show figures for a run that did not finish in time. The limit is measured on
// the real clock (only Date is faked), so the test takes about 20 s.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await closeRigs();
});

const LIMIT_TEST_MS = 30_000;

describe('the 20-second limit on a claude that exits 0 when it is stopped', () => {
  it(
    'answers plan usage did not answer within 20 s before 22 s, not the figures it printed, with the stand-in no longer running',
    async () => {
      const standIn = await putStandIn('exits 0 when stopped');
      const rig = await startRig(await fixtureDirs(oneSession(assistant({ id: 'msg_1', at: T0 }))));
      const pressed = performance.now();

      const response = await rig.app.request('/api/live/plan-usage', { method: 'POST' });

      const elapsed = performance.now() - pressed;
      const left = standIn.runsNow().map((start) => running(start.pid));
      const body = (await response.json()) as { ok: boolean; message?: string };
      expect({ ok: body.ok, message: body.message, notAfter22s: elapsed < 22_000, running: left }).toEqual({
        ok: false,
        message: 'plan usage did not answer within 20 s',
        notAfter22s: true,
        running: [false],
      });
    },
    LIMIT_TEST_MS,
  );
});

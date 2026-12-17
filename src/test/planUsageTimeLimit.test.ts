import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UsageLine } from '../core/planUsage';
import { assistant, fixtureDirs, oneSession, T0 } from './jsonl';
import { closeRigs, LIVE_NOW, startRig } from './liveFixtures';
import { putStandIn, running } from './planUsageStandIn';

// Ticket #46, criterion 5 and spec Failure 48: "When it has not finished within 20 seconds: the process
// is stopped and Live says "plan usage did not answer within 20 s"." The stand-in `claude` never finishes
// its usage run. The limit is measured on the real clock (performance.now; only Date is faked), so each
// test takes 20 s; they live in their own file so the runner can run them beside the others. The bound
// is pinned from both sides: an answer before 19.9 s means a shorter limit, one after 22 s a longer one.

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

interface Answer {
  ok: boolean;
  lines?: UsageLine[];
  message?: string;
}

describe('the 20-second limit', () => {
  it(
    'answers plan usage did not answer within 20 s once 20 s have passed',
    async () => {
      await putStandIn('never finishes');
      const rig = await startRig(await fixtureDirs(oneSession(assistant({ id: 'msg_1', at: T0 }))));
      const pressed = performance.now();

      const response = await rig.app.request('/api/live/plan-usage', { method: 'POST' });

      const elapsed = performance.now() - pressed;
      const body = (await response.json()) as Answer;
      expect({
        status: response.status,
        ok: body.ok,
        message: body.message,
        notBefore20s: elapsed >= 19_900,
        notAfter22s: elapsed < 22_000,
      }).toEqual({ status: 200, ok: false, message: 'plan usage did not answer within 20 s', notBefore20s: true, notAfter22s: true });
    },
    LIMIT_TEST_MS,
  );

  // Ruling 13: stopped means no process with the stand-in's pid is left running once the answer is given. The pid is read and checked
  // in the same turn as the answer (runsNow): an awaited read gives Node time to reap a child that was only signalled when the answer
  // left, which made this check pass or fail on how fast the machine ended the stand-in.
  it(
    'stops the stand-in that did not finish before it answers',
    async () => {
      const claude = await putStandIn('never finishes');
      const rig = await startRig(await fixtureDirs(oneSession(assistant({ id: 'msg_1', at: T0 }))));

      await rig.app.request('/api/live/plan-usage', { method: 'POST' });

      expect(claude.runsNow().map((start) => running(start.pid))).toEqual([false]);
    },
    LIMIT_TEST_MS,
  );
});

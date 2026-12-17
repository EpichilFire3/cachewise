import { existsSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assistant, fixtureDirs, oneSession, T0, tempDir } from './jsonl';
import { closeRigs, LIVE_NOW, startRig } from './liveFixtures';
import { running } from './planUsageStandIn';

// Ticket #55 and spec Failure 48: "When it has not finished within 20 seconds: the process is stopped and Live says "plan usage did not
// answer within 20 s"". This stand-in `claude` ignores SIGTERM, the signal the 20 s stop sends first, and never finishes, so waiting for it
// to exit after that signal would hold the answer, and with it every joined press (Failure 49), for good. It is its own stand-in because
// planUsageStandIn's kinds all end on SIGTERM. The limit is measured on the real clock (only Date is faked), so the test takes about 21 s.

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

/** Puts first on PATH a `claude` that logs its pid, ignores SIGTERM (an ignored signal stays ignored across exec) and never finishes. */
async function putTermIgnoringStandIn(): Promise<() => number[]> {
  const dir = await tempDir();
  const log = join(dir, 'pids.log');
  const script = ['#!/bin/sh', `printf '%s\\n' "$$" >> '${log}'`, "trap '' TERM", 'exec tail -f /dev/null', ''].join('\n');
  await writeFile(join(dir, 'claude'), script, { mode: 0o755 });
  vi.stubEnv('PATH', `${dir}${delimiter}${process.env.PATH ?? ''}`);
  // Read in the same turn as the answer, so the check sees the process as it was when the answer was given.
  return () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map(Number) : []);
}

describe('the 20-second limit on a claude that ignores SIGTERM', () => {
  it(
    'answers plan usage did not answer within 20 s before 22 s, with the stand-in no longer running',
    async () => {
      const pids = await putTermIgnoringStandIn();
      const rig = await startRig(await fixtureDirs(oneSession(assistant({ id: 'msg_1', at: T0 }))));
      const pressed = performance.now();

      const response = await rig.app.request('/api/live/plan-usage', { method: 'POST' });

      const elapsed = performance.now() - pressed;
      const left = pids().map(running);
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

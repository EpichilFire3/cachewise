import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TICKER_SESSIONS, type Demo } from '../server/demo';
import type { LiveResponse } from '../server/liveRoutes';
import { removeTempDirs } from './jsonl';
import { closeDemos, demoApp, sessionRequests, startDemo, untilTickerRequests } from './demoRig';
import { MIN } from './replayFixtures';

// Ticket #53, spec Behaviour 25 and Failure 31: the ticker appends one made-up request to one of the two demo
// sessions in turn, the first at startup and then every 4 minutes; a failed ticker write is logged once, stops
// the ticker, and the demo keeps serving. The clock and the timers are faked and start at the real instant the
// test starts (ledger Ruling 4); the tests move them with advanceTimersByTimeAsync. A ticker write is made to
// fail by putting a folder where the second ticker session's file was, which fails for any user.

let start = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  start = Date.now();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await closeDemos();
  vi.useRealTimers();
  await removeTempDirs();
});

/** Replaces the ticker session's file with a folder, so the ticker's next write to it fails. */
async function breakTickerFile(demo: Demo, index: 0 | 1): Promise<void> {
  const path = join(demo.logDir, TICKER_SESSIONS[index].file);
  await rm(path, { force: true });
  await mkdir(path);
}

interface Logs {
  /** Resolves at the first log call. */
  first: Promise<void>;
  count: () => number;
}

/** Counts every log call from now on (ledger Ruling 8), printing nothing. */
function captureLogs(): Logs {
  const state = { calls: 0, release: (): void => undefined };
  const first = new Promise<void>((resolve) => {
    state.release = resolve;
  });
  const note = (): void => {
    state.calls += 1;
    state.release();
  };
  vi.spyOn(console, 'error').mockImplementation(note);
  vi.spyOn(console, 'warn').mockImplementation(note);
  vi.spyOn(console, 'log').mockImplementation(note);
  vi.spyOn(console, 'info').mockImplementation(note);
  vi.spyOn(process.stderr, 'write').mockImplementation(() => {
    note();
    return true;
  });
  return { first, count: () => state.calls };
}

/** Lets file work the ticker started finish (ledger Ruling 16): reads of the first ticker file, a timer turn between each. */
async function settle(demo: Demo): Promise<void> {
  const path = join(demo.logDir, TICKER_SESSIONS[0].file);
  await readFile(path, 'utf8');
  await vi.advanceTimersByTimeAsync(0);
  await readFile(path, 'utf8');
  await vi.advanceTimersByTimeAsync(0);
  await readFile(path, 'utf8');
  await vi.advanceTimersByTimeAsync(0);
}

/** Startup, the second ticker file broken, and the 4-minute tick that fails on it, once it is logged. */
async function failedTick(demo: Demo): Promise<Logs> {
  await breakTickerFile(demo, 1);
  const logs = captureLogs();
  await vi.advanceTimersByTimeAsync(4 * MIN);
  await logs.first;
  return logs;
}

describe('demo ticker', () => {
  it('appends a request every 4 minutes, alternating between the two sessions', async () => {
    const demo = await startDemo(start);
    await vi.advanceTimersByTimeAsync(4 * MIN);
    await untilTickerRequests(demo, start, 2);

    await vi.advanceTimersByTimeAsync(4 * MIN);

    const ticks = await untilTickerRequests(demo, start, 3);
    expect(ticks).toEqual([
      { session: 0, at: start },
      { session: 1, at: start + 4 * MIN },
      { session: 0, at: start + 8 * MIN },
    ]);
  }, 20_000);
});

describe('a failed ticker write', () => {
  it('logs the failure once', async () => {
    const demo = await startDemo(start);
    const logs = await failedTick(demo);

    await vi.advanceTimersByTimeAsync(8 * MIN);
    await settle(demo);

    expect(logs.count()).toBe(1);
  }, 20_000);

  it('stops the ticker', async () => {
    const demo = await startDemo(start);
    await failedTick(demo);

    await vi.advanceTimersByTimeAsync(8 * MIN);
    await settle(demo);

    expect(await sessionRequests(demo, 0, start)).toEqual([{ session: 0, at: start }]);
  }, 20_000);

  it('keeps serving the demo live view', async () => {
    const rig = await demoApp(start);
    await failedTick(rig.demo);

    const response = await rig.app.request('/api/live');

    expect({ status: response.status, demo: ((await response.json()) as LiveResponse).demo }).toEqual({ status: 200, demo: true });
  }, 20_000);
});

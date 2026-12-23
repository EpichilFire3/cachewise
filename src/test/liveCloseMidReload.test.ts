import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME_FILES } from '../server/homeFolder';
import { assistant, humanPrompt, SEC } from './jsonl';
import { appendLines, closeRigs, LIVE_NOW, seedSettings, sessionDirs, startRig, waitingLines } from './liveFixtures';

// Ticket #69, after review: closing the live state while a reload is already running. Live.close "resolves once the
// reload already running has finished, after which nothing more is read or written". The reload here is parked in
// its reconcile, writing the cancel of the first away gap's notify (a typed prompt closed it) to the hook log, with a
// second away gap still to arm. The hook log is a named pipe, so that write waits until the test reads the pipe:
// the close cannot resolve while the write is parked, and the second gap's notify is never armed once closed.
// Linux only, like the hook command tests. The clock and the scan's timers are faked, so their count is readable.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

/** Lets the event loop turn, real I/O included, until `done` holds or `ms` of real time have passed. */
async function until(done: () => boolean, ms: number): Promise<boolean> {
  const by = performance.now() + ms;
  while (!done() && performance.now() < by) await new Promise((resolve) => setImmediate(resolve));
  return done();
}

describe('closing the live state while a reload runs', () => {
  it('resolves only after the parked hook log write, and arms no notify once closed', async () => {
    const end = LIVE_NOW - 10 * SEC;
    const dirs = await sessionDirs(end, ...waitingLines(end));
    await seedSettings(dirs.homeDir, { notifyOn: true, notifyBeforeMinutes: 10 });
    const rig = await startRig(dirs);
    const hookLog = join(dirs.homeDir, HOME_FILES.hookLog);
    await promisify(execFile)('mkfifo', [hookLog]);
    // A typed prompt closes the first away gap; the reply's end of turn opens a second, due 50 minutes on.
    const next = LIVE_NOW + 5 * SEC;
    await appendLines(dirs, next, humanPrompt(LIVE_NOW), assistant({ id: 'msg_end_2', at: next, stop: 'end_turn', usage: { write1h: 100_000 } }));
    vi.advanceTimersByTime(5 * SEC);
    const reloaded = await until(() => rig.live.history().sessions[0]?.awayGaps.length === 2, 10_000);

    const state = { isClosed: false };
    const closed = rig.live.close().then(() => {
      state.isClosed = true;
    });
    // A close that does not wait resolves within a few turns of the loop.
    await until(() => state.isClosed, 200);
    const closedWhileParked = state.isClosed;
    const written = await readFile(hookLog, 'utf8');
    await closed;

    expect({ reloaded, closedWhileParked, cancelled: written.includes('"kind":"cancelled"'), timers: vi.getTimerCount() }).toEqual({
      reloaded: true,
      closedWhileParked: false,
      cancelled: true,
      timers: 0,
    });
  });
});

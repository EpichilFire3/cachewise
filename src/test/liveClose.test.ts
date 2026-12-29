import { access, rm } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appendLines, closeRigs, LIVE_NOW, sessionDirs, startRig, waitingLines, workingLines } from './liveFixtures';
import { MIN } from './replayFixtures';

// Ticket #69 (origin discovered): the demo live view test of ticket #53 failed now and then removing the demo's
// home folder, ENOTEMPTY, because the live state went on reading the logs and writing its parse cache there after
// it was closed. Closing the live state stops it, as the rigs that close it say: closeDemos "stops every ticker and
// live state and removes the demo's folders", stopRig stops it "as a server stop does, so the same folders can be
// started again". So once the close has resolved, a scan queued before it writes nothing to the home folder: the
// folder the caller then removes stays removed. The scan's timers are faked, so a minute of scans is queued at once.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

/** Whether the path exists at some point within `ms` of real time, looked for every 10 ms. */
async function appearsWithin(path: string, ms: number): Promise<boolean> {
  const until = performance.now() + ms;
  while (performance.now() < until) {
    if (await access(path).then(() => true, () => false)) return true;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return false;
}

describe('closing the live state', () => {
  it('writes nothing to the home folder once closed, with a minute of scans still queued', async () => {
    const dirs = await sessionDirs(LIVE_NOW, ...workingLines(LIVE_NOW));
    const rig = await startRig(dirs);
    // A changed transcript, so every queued scan has a history to load and a parse cache to write.
    await appendLines(dirs, LIVE_NOW + MIN, ...waitingLines(LIVE_NOW + MIN));
    vi.advanceTimersByTime(MIN);

    await rig.live.close();
    vi.useRealTimers();
    await rm(dirs.homeDir, { recursive: true, force: true });

    expect(await appearsWithin(dirs.homeDir, 1_000)).toBe(false);
  });
});

import type { Channel, HookRecord } from '../core/live';
import type { RunPowerShell } from '../server/windowsNotify';
import { deadline, LIVE_NOW, nextHookRecord, seedSettings, sendJson, sessionDirs, startRig, waitingLines5m, type LiveRig } from './liveFixtures';
import { MIN } from './replayFixtures';

// The running app with one notify about to fire, for the notification channel tests of ticket #28.

/** The 5-minute window and M = 1 are due 4 minutes after the end of turn: 2.5 s after LIVE_NOW. */
export const END = LIVE_NOW - 4 * MIN + 2_500;

/** A session whose notify comes due 2.5 s after LIVE_NOW, with the given channel chosen. */
export async function dueRig(notifyChannel: Channel, run?: RunPowerShell, lines: string[] = waitingLines5m(END), port = 0): Promise<LiveRig> {
  const dirs = await sessionDirs(END, ...lines);
  await seedSettings(dirs.homeDir, { notifyOn: true, notifyBeforeMinutes: 1, notifyChannel });
  return startRig(dirs, port, run);
}

/** The open tab's report of whether it showed the notification just fired. */
export function report(rig: LiveRig, shown: boolean): Promise<Response> {
  return sendJson(rig.app, 'POST', '/api/live/notified', JSON.stringify({ sessionId: 'sess-1', shown }));
}

/** The fired record once the hook log holds it, bounded on setTimeout. */
export function firedRecord(rig: LiveRig): Promise<HookRecord> {
  return deadline(20_000, nextHookRecord(rig.homeDir, (r) => r.kind === 'fired'), 'the fired record');
}

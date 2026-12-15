import type { Channel, RewriteAlert } from '../core/live';
import type { Live } from '../server/live';
import type { LiveSettings } from '../server/liveSettings';
import type { RunPowerShell } from '../server/windowsNotify';
import { fakePowerShell, type SendInput } from './fakePowerShell';
import { LIVE_NOW, seedSettings, sessionDirs, startRig, type LiveRig } from './liveFixtures';
import { MIN } from './replayFixtures';
import { requestLine, SWITCHED_MODEL } from './rewriteTotalsFixtures';
import { customTitle } from './titles';

// The running app over one live session, for the rewrite alert tests of ticket #39. The session's
// requests use the jsonl.ts default model, which has no price-file entry. A rewrite's tokens are what the
// request before it cached (reads plus writes) less what this one read, at most what this one wrote.
// PowerShell is the fake of fakePowerShell.ts, the declared external boundary; every send it is asked
// for is a rewrite alert, as the notify hook is off unless a test turns it on.

export const TITLE = 'Compaction study';

/** The session's one request before the server starts: 100,000 tokens written on the 5-minute window. */
export const BEFORE = LIVE_NOW - MIN;

export function baseLines(): string[] {
  return [customTitle(TITLE, 'sess-1'), requestLine('msg_0', BEFORE, { write5m: 100_000 })];
}

/** After baseLines (100,000 cached): a model switch that reads nothing and writes 50,000: 50,000 rewritten tokens. */
export const switch50k = (at: number): string => requestLine('msg_1', at, { write5m: 50_000 }, SWITCHED_MODEL);

/** After a request that cached at least 50,000: reads 5,000 and writes 45,000: 45,000 rewritten tokens, a cause that alerts. */
export const sentinel45k = (at: number): string => requestLine('msg_2', at, { read: 5_000, write5m: 45_000 });

export const sentText = (send: SendInput): string => `${send.title} ${send.body}`.toLowerCase();

export interface RecordingShell {
  run: RunPowerShell;
  sends: SendInput[];
  /** The n-th send (1-based), once it is asked for. */
  nth: (n: number) => Promise<SendInput>;
}

/** fakePowerShell, with a wait for the n-th send. */
export function recordingShell(send?: () => ReturnType<RunPowerShell>): RecordingShell {
  const shell = fakePowerShell(send === undefined ? {} : { send });
  const waiting: { n: number; resolve: (input: SendInput) => void }[] = [];
  const settle = (): void => {
    for (const waiter of [...waiting]) {
      const hit = shell.sends[waiter.n - 1];
      if (hit === undefined) continue;
      waiting.splice(waiting.indexOf(waiter), 1);
      waiter.resolve(hit);
    }
  };
  const run: RunPowerShell = (script, input, signal) => {
    const result = shell.run(script, input, signal);
    settle();
    return result;
  };
  return {
    run,
    sends: shell.sends,
    nth: (n) =>
      new Promise((resolve) => {
        waiting.push({ n, resolve });
        settle();
      }),
  };
}

/** The app over a log folder holding the session file, last written at `at`, with the channel chosen. */
export async function alertRig(
  notifyChannel: Channel,
  lines: string[],
  at: number,
  run?: RunPowerShell,
  patch: Partial<LiveSettings> = {},
  port = 0,
): Promise<LiveRig> {
  const dirs = await sessionDirs(at, ...lines);
  await seedSettings(dirs.homeDir, { notifyChannel, ...patch });
  return startRig(dirs, port, run);
}

/** The first rewrite alert the server pushes to its listeners. */
export function nextAlert(live: Live): Promise<RewriteAlert> {
  return new Promise((resolve) => {
    const state: { done: boolean; off: (() => void) | null } = { done: false, off: null };
    state.off = live.subscribe((event) => {
      if (state.done || event.type !== 'alert') return;
      state.done = true;
      state.off?.();
      resolve(event.alert);
    });
    if (state.done) state.off?.();
  });
}

/** Every rewrite alert the server pushes to its listeners from now on. */
export function alertsOf(live: Live): RewriteAlert[] {
  const seen: RewriteAlert[] = [];
  live.subscribe((event) => {
    if (event.type === 'alert') seen.push(event.alert);
  });
  return seen;
}

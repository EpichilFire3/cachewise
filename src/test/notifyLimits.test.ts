import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Channel } from '../core/live';
import { loadHookLog } from '../server/hookLog';
import { createWindowsChannel } from '../server/windowsNotify';
import { exitsAfter, fakePowerShell, TOAST } from './fakePowerShell';
import { closeRigs, LIVE_NOW, nextHookRecord, openEvents, type EventStream, type LiveRig } from './liveFixtures';
import { dueRig, report } from './notifyRig';

// Ticket #28, Behaviour 15 and Failure 33: a tab has 3 seconds to report that it showed the notification
// and a Windows send has 20 seconds; past its limit the notify moves to the other channel, and what the
// first one does later changes nothing in the log. The clock and the timers are fake here and move only
// when a test moves them, so no test waits for a limit; a hang ends at the test's own timeout.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

/** The notify of dueRig comes due this long after the start. */
const DUE_MS = 2_500;

const fired = (rig: LiveRig) => nextHookRecord(rig.homeDir, (r) => r.kind === 'fired');

const loggedChannels = async (rig: LiveRig) =>
  (await loadHookLog(rig.homeDir)).map((r) => ({ kind: r.kind, delivered: r.delivered, channel: r.channel }));

describe("the tab's 3 seconds", () => {
  const reports: { when: string; ms: number; channel: Channel }[] = [
    { when: 'just under 3 seconds', ms: 2_999, channel: 'browser' },
    { when: 'just over 3 seconds', ms: 3_001, channel: 'windows' },
  ];

  it.each(reports)('logs $channel when the tab reports the notification after $when', async ({ ms, channel }) => {
    const rig = await dueRig('browser', fakePowerShell().run);
    const events = await openEvents(rig.app);
    await vi.advanceTimersByTimeAsync(DUE_MS);
    await events.next((e) => e.event === 'notify');

    await vi.advanceTimersByTimeAsync(ms);
    await report(rig, true);

    await fired(rig);
    expect(await loggedChannels(rig)).toEqual([{ kind: 'fired', delivered: true, channel }]);
  });
});

describe('the 20 seconds of a Windows send', () => {
  /** The app with Windows chosen and a tab open, its send asked for and answered only after answerMs. */
  async function sendingRig(answerMs: number): Promise<{ rig: LiveRig; events: EventStream }> {
    const shell = fakePowerShell({ send: exitsAfter(answerMs) });
    const rig = await dueRig('windows', shell.run);
    const events = await openEvents(rig.app);
    await vi.advanceTimersByTimeAsync(DUE_MS);
    await shell.sent;
    return { rig, events };
  }

  it('logs windows when the send succeeds just under 20 seconds', async () => {
    const { rig } = await sendingRig(19_999);

    await vi.advanceTimersByTimeAsync(20_001);

    await fired(rig);
    expect(await loggedChannels(rig)).toEqual([{ kind: 'fired', delivered: true, channel: 'windows' }]);
  });

  it('uses the browser and names it in the log when the send takes over 20 seconds', async () => {
    const { rig, events } = await sendingRig(60_000);

    await vi.advanceTimersByTimeAsync(20_001);
    await events.next((e) => e.event === 'notify');
    await report(rig, true);

    await fired(rig);
    expect(await loggedChannels(rig)).toEqual([{ kind: 'fired', delivered: true, channel: 'browser' }]);
  });

  it('keeps the log unchanged when the send succeeds after the notify moved on', async () => {
    const { rig, events } = await sendingRig(20_500);
    await vi.advanceTimersByTimeAsync(20_001);
    await events.next((e) => e.event === 'notify');
    await report(rig, true);
    await fired(rig);

    await vi.advanceTimersByTimeAsync(1_000);

    expect(await loggedChannels(rig)).toEqual([{ kind: 'fired', delivered: true, channel: 'browser' }]);
  });

  it('stops PowerShell and gives the reason when a send takes over 20 seconds', async () => {
    const shell = fakePowerShell({ send: exitsAfter(60_000) });
    const sending = createWindowsChannel(shell.run).send(TOAST);
    await shell.sent;

    await vi.advanceTimersByTimeAsync(20_001);

    expect({ attempt: await sending, stopped: shell.sendSignals.map((s) => s.aborted) }).toEqual({
      attempt: { ok: false, reason: 'took over 20 seconds' },
      stopped: [true],
    });
  });
});

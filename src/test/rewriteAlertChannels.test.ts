import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunPowerShell } from '../server/windowsNotify';
import { cannotStart, exits } from './fakePowerShell';
import { SEC } from './jsonl';
import { appendLines, closeRigs, deadline, LIVE_NOW, nextLive, openEvents, sendJson } from './liveFixtures';
import { alertRig, alertsOf, baseLines, BEFORE, nextAlert, recordingShell, sentinel45k, sentText, switch50k } from './rewriteAlertRig';

// Ticket #39 AC5: a rewrite alert goes through the notify channel setting, to the other channel when the
// chosen one cannot deliver, as the notify does (ticket #28, Behaviour 15). The browser channel is the open
// tab (GET /api/live/events) and its report through Live.reportAlert (ledger Ruling 6); Windows is the fake
// PowerShell. Windows unable is a send that exits 1 or PowerShell that cannot start (Ruling 7). The alert is
// 50,000 rewritten tokens, worded "50K tokens" (spec ui-declutter Behaviour 2, ticket #93); the later 45,000
// one marks where an absence is read. The clock is frozen at
// LIVE_NOW and runs on (Date only).

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

describe('Windows chosen', () => {
  const unable: { name: string; send: () => ReturnType<RunPowerShell> }[] = [
    { name: 'exits 1', send: exits(1) },
    { name: 'cannot start', send: cannotStart },
  ];

  it.each(unable)('shows the alert in the open tab when PowerShell $name', async ({ send }) => {
    const shell = recordingShell(send);
    const rig = await alertRig('windows', baseLines(), BEFORE, shell.run);
    await openEvents(rig.app);
    const shown = nextAlert(rig.live);

    await appendLines(rig, LIVE_NOW, switch50k(LIVE_NOW));
    const alert = await deadline(10_000, shown, 'the alert in the tab');

    expect({ sessionId: alert.sessionId, tokens: `${alert.title} ${alert.body}`.includes('50K tokens') }).toEqual({ sessionId: 'sess-1', tokens: true });
  }, 20_000);

  // The settings change pushes a live event, which comes after any alert event of the delivered send.
  it('shows no alert in the open tab when Windows delivers', async () => {
    const shell = recordingShell();
    const rig = await alertRig('windows', baseLines(), BEFORE, shell.run);
    await openEvents(rig.app);
    const inTab = alertsOf(rig.live);
    await appendLines(rig, LIVE_NOW, switch50k(LIVE_NOW));
    await deadline(10_000, shell.nth(1), 'the Windows send');
    const changed = nextLive(rig.live, (s) => s.settings.notifyBeforeMinutes === 3);

    await sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify({ notifyBeforeMinutes: 3 }));
    await deadline(6_000, changed, 'the live event after the settings change');

    expect(inTab).toEqual([]);
  }, 25_000);
});

describe('browser chosen', () => {
  it('sends the alert to Windows when no tab is open', async () => {
    const shell = recordingShell();
    const rig = await alertRig('browser', baseLines(), BEFORE, shell.run);

    await appendLines(rig, LIVE_NOW, switch50k(LIVE_NOW));
    const sent = await deadline(10_000, shell.nth(1), 'the Windows send');

    expect(sentText(sent)).toContain('50k tokens');
  }, 20_000);

  it('sends Windows the words the tab was given when the tab reports it not shown', async () => {
    const shell = recordingShell();
    const rig = await alertRig('browser', baseLines(), BEFORE, shell.run);
    await openEvents(rig.app);
    const shown = nextAlert(rig.live);
    await appendLines(rig, LIVE_NOW, switch50k(LIVE_NOW));
    const alert = await deadline(10_000, shown, 'the alert in the tab');

    rig.live.reportAlert('sess-1', false);
    const sent = await deadline(10_000, shell.nth(1), 'the Windows send');

    expect({ title: sent.title, body: sent.body }).toEqual({ title: alert.title, body: alert.body });
  }, 25_000);

  // Ledger Ruling 8: the ticket states no wait for a silent tab; 15 s bounds it.
  it('sends the alert to Windows when the tab never reports', async () => {
    const shell = recordingShell();
    const rig = await alertRig('browser', baseLines(), BEFORE, shell.run);
    await openEvents(rig.app);

    await appendLines(rig, LIVE_NOW, switch50k(LIVE_NOW));
    const sent = await deadline(15_000, shell.nth(1), 'the Windows send');

    expect(sentText(sent)).toContain('50k tokens');
  }, 25_000);

  // After the tab showed the 50,000 alert the channel moves to Windows, so the first Windows send must be the 45,000 one.
  it('sends nothing to Windows when the tab shows the alert', async () => {
    const shell = recordingShell();
    const rig = await alertRig('browser', baseLines(), BEFORE, shell.run);
    await openEvents(rig.app);
    const shown = nextAlert(rig.live);
    await appendLines(rig, LIVE_NOW, switch50k(LIVE_NOW));
    await deadline(10_000, shown, 'the alert in the tab');
    rig.live.reportAlert('sess-1', true);
    await sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify({ notifyChannel: 'windows' }));

    await appendLines(rig, LIVE_NOW + SEC, sentinel45k(LIVE_NOW + SEC));
    const sent = await deadline(10_000, shell.nth(1), 'the first Windows send');

    expect(sentText(sent)).toContain('45k tokens');
  }, 25_000);
});

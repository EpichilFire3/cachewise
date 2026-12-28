import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SettingsResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import type { WindowsStatus } from '../server/windowsNotify';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { compaction, fixtureDirs, getJson, jsonl, loadFixture, SEC, T0, type Files } from './jsonl';
import { closeRigs, fakeNotification, liveOf, sendJson, startRig, stopRig, type LiveRig } from './liveFixtures';
import { MIN } from './replayFixtures';
import { noRewrites, requestLine, SWITCHED_MODEL } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';
import { switchLabelled } from './settingRows';
import { liveResponse, NOW } from './shellFixtures';
import { said } from './statementText';
import { runPaths } from './titles';

// Ticket #39 AC8 and AC9: Settings gains a switch for rewrite alerts, on by default, kept in the settings file and
// on when the file has no value for it; the server counts the rewrites in the loaded logs that would have sent an
// alert. Spec ui-declutter-and-cache-actions Behaviour 65 words the switch and its one help line. A change of the wrong type is refused
// with 400 and changes nothing, as the settings route answers every such body (liveSettings.test.ts).

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await closeRigs();
});

const put = (rig: LiveRig, body: string) => sendJson(rig.app, 'PUT', '/api/live/settings', body);

describe('Rewrite alerts setting', () => {
  it('serves the switch on with no settings file', async () => {
    const rig = await startRig(await fixtureDirs({}));

    const { settings } = await liveOf(rig.app);

    expect(settings.rewriteAlerts).toBe(true);
  });

  it('reads a settings file with no value for it as on', async () => {
    const dirs = await fixtureDirs({});
    await writeFile(join(dirs.homeDir, 'settings.json'), JSON.stringify({ hookRoute: false, notifyOn: true, notifyBeforeMinutes: 3, notifyChannel: 'windows', notifyOnSince: T0 }));
    const rig = await startRig(dirs);

    const { settings } = await liveOf(rig.app);

    expect({ rewriteAlerts: settings.rewriteAlerts, notifyOn: settings.notifyOn, minutes: settings.notifyBeforeMinutes }).toEqual({ rewriteAlerts: true, notifyOn: true, minutes: 3 });
  });

  it('keeps the switch off across a server restart', async () => {
    const rig = await startRig(await fixtureDirs({}));
    await put(rig, JSON.stringify({ rewriteAlerts: false }));
    stopRig(rig);
    const restarted = await startRig(rig);

    const { settings } = await liveOf(restarted.app);

    expect(settings.rewriteAlerts).toBe(false);
  });

  it('writes the switch off to the settings file', async () => {
    const rig = await startRig(await fixtureDirs({}));

    await put(rig, JSON.stringify({ rewriteAlerts: false }));

    const saved = JSON.parse(await readFile(join(rig.homeDir, 'settings.json'), 'utf8')) as { rewriteAlerts?: unknown };
    expect(saved.rewriteAlerts).toBe(false);
  });

  const wrong: { name: string; body: string }[] = [
    { name: 'a string', body: '{"rewriteAlerts":"off"}' },
    { name: 'null', body: '{"rewriteAlerts":null}' },
    { name: 'a number', body: '{"rewriteAlerts":0}' },
  ];

  it.each(wrong)('refuses a change whose switch is $name and keeps it on', async ({ body }) => {
    const rig = await startRig(await fixtureDirs({}));

    const response = await put(rig, body);

    const { settings } = await liveOf(rig.app);
    expect({ status: response.status, rewriteAlerts: settings.rewriteAlerts }).toEqual({ status: 400, rewriteAlerts: true });
  });
});

// The jsonl.ts default model, with no price-file entry, and SWITCHED_MODEL, with none either. A rewrite's
// tokens are what the request before it cached less what this one read, at most what this one wrote.
// Alerting: msg_1, model switch 30,000; msg_2, model switch back 25,000 (30,000 cached); msg_r1 in the run,
// model switch 50,000. Not: msg_3, expiry 25,000 (7 minutes after a 5-minute write); msg_4, model switch
// 19,000 (40,000 cached); msg_5, compaction. Three would have sent an alert.
const paths = runPaths('proj-a', 'sess-1', 'agent-r1');
const MIXED: Files = {
  [paths.session]: jsonl(
    requestLine('msg_0', T0, { write5m: 100_000 }),
    requestLine('msg_1', T0 + MIN, { write5m: 30_000 }, SWITCHED_MODEL),
    requestLine('msg_2', T0 + 2 * MIN, { write5m: 25_000 }),
    requestLine('msg_3', T0 + 9 * MIN, { write5m: 40_000 }),
    requestLine('msg_4', T0 + 10 * MIN, { write5m: 19_000 }, SWITCHED_MODEL),
    compaction(T0 + 10 * MIN + 30 * SEC),
    requestLine('msg_5', T0 + 11 * MIN, { write5m: 30_000 }),
  ),
  [paths.run]: jsonl(requestLine('msg_r0', T0 + 3 * MIN, { write5m: 50_000 }), requestLine('msg_r1', T0 + 4 * MIN, { write5m: 50_000 }, SWITCHED_MODEL)),
};

describe('alertCount', () => {
  const rows: { name: string; files: Files; count: number }[] = [
    { name: 'the mixed logs', files: MIXED, count: 3 },
    { name: 'logs with no rewrite', files: noRewrites, count: 0 },
    { name: 'an empty log folder', files: {}, count: 0 },
  ];

  it.each(rows)('counts $count for $name', async ({ files, count }) => {
    const loaded = await loadFixture(files);

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect(body.alertCount).toBe(count);
  });
});

const STATUS: WindowsStatus = {
  available: true,
  hasEntry: false,
  hasIcon: false,
  entry: 'HKCU:\\Software\\Example\\entry-qx7',
  iconPath: null,
  removeCommand: 'Remove-Both-qx7',
};

/** The live settings screen with the switch saved as given. */
function settingsMarkup(rewriteAlerts: boolean): string {
  const base = liveResponse([]);
  const live: LiveResponse = { ...base, settings: { ...base.settings, rewriteAlerts } };
  return renderSeeded(
    [
      [['live'], live],
      [['live', 'windows'], STATUS],
    ],
    createElement(LiveSettings),
    NOW,
  );
}

describe('Settings screen', () => {
  const states: { saved: string; rewriteAlerts: boolean }[] = [
    { saved: 'on', rewriteAlerts: true },
    { saved: 'off', rewriteAlerts: false },
  ];

  it.each(states)('shows the switch "Alert on unexpected re-reads" $saved when it is saved $saved', ({ rewriteAlerts }) => {
    fakeNotification('granted');

    expect(switchLabelled(settingsMarkup(rewriteAlerts), 'Alert on unexpected re-reads').on).toBe(rewriteAlerts);
  });

  it('says under the switch when an alert comes', () => {
    fakeNotification('granted');

    expect(said(settingsMarkup(true))).toContain('when 20k tokens or more are re-read for a reason other than time.');
  });
});

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SettingsResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import type { WindowsStatus } from '../server/windowsNotify';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { Shell } from '../ui/Shell';
import { compaction, fixtureDirs, getJson, jsonl, loadFixture, SEC, T0, type Files } from './jsonl';
import { closeRigs, fakeNotification, liveOf, sendJson, startRig, stopRig, textOf, type LiveRig } from './liveFixtures';
import { MIN } from './replayFixtures';
import { noRewrites, requestLine, SWITCHED_MODEL } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';
import { screenData } from './shellScreens';
import { runPaths } from './titles';

// Ticket #39 AC8 and AC9: Settings gains a Rewrite alerts switch, on by default, kept in the settings file
// and on when the file has no value for it; and one line saying how many rewrites in the loaded logs would
// have sent an alert, "none" when there are none (ledger Ruling 10). A change of the wrong type is refused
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
  it('names the Rewrite alerts switch', () => {
    fakeNotification('granted');

    expect(textOf(settingsMarkup(true))).toContain('rewrite alerts');
  });

  it('shows the saved switch state', () => {
    fakeNotification('granted');

    expect(settingsMarkup(false)).not.toBe(settingsMarkup(true));
  });
});

/** The text of the Settings screen, every query seeded, with this many rewrites that would have alerted. */
async function settingsScreenText(alertCount: number): Promise<string> {
  const data = (await screenData()).map(([key, value]): [QueryKey, unknown] =>
    key.length === 1 && key[0] === 'settings' ? [key, { ...(value as SettingsResponse), alertCount }] : [key, value],
  );
  return textOf(renderSeeded(data, createElement(Shell, { route: { name: 'settings' } }), NOW));
}

describe('Settings alert count line', () => {
  it('says 37 rewrites would have sent an alert', async () => {
    expect(await settingsScreenText(37)).toMatch(/\b37\b[^.]{0,80}alert|alert[^.]{0,80}\b37\b/);
  });

  it('says none when no rewrite would have sent one', async () => {
    expect(await settingsScreenText(0)).toMatch(/\bnone\b[^.]{0,80}alert|alert[^.]{0,80}\bnone\b/);
  });
});

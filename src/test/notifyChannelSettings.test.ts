import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fixtureDirs, T0 } from './jsonl';
import { closeRigs, liveOf, sendJson, startRig, stopRig, type LiveRig } from './liveFixtures';

// Ticket #28, Behaviour 14: the hook's channel is browser or Windows, default browser, and persists with
// the other hook settings. Failure 31: an unknown channel is refused and changes nothing.

afterEach(closeRigs);

const put = (rig: LiveRig, body: Record<string, unknown>) => sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify(body));

describe('notify channel setting', () => {
  it('serves the browser channel by default', async () => {
    const rig = await startRig(await fixtureDirs({}));

    const body = await liveOf(rig.app);

    expect(body.settings.notifyChannel).toBe('browser');
  });

  it('reads a settings file saved without a channel as browser', async () => {
    const dirs = await fixtureDirs({});
    await writeFile(
      join(dirs.homeDir, 'settings.json'),
      JSON.stringify({ hookRoute: false, notifyOn: true, notifyBeforeMinutes: 3, notifyOnSince: T0 }),
    );
    const rig = await startRig(dirs);

    const { settings } = await liveOf(rig.app);

    expect({ channel: settings.notifyChannel, notifyOn: settings.notifyOn, minutes: settings.notifyBeforeMinutes }).toEqual({
      channel: 'browser',
      notifyOn: true,
      minutes: 3,
    });
  });

  it('keeps the Windows channel across a server restart', async () => {
    const rig = await startRig(await fixtureDirs({}));
    await put(rig, { notifyChannel: 'windows' });
    stopRig(rig);
    const restarted = await startRig(rig);

    const body = await liveOf(restarted.app);

    expect(body.settings.notifyChannel).toBe('windows');
  });

  const unknown: { name: string; channel: unknown }[] = [
    { name: 'a name that does not exist', channel: 'email' },
    { name: 'a channel in the wrong case', channel: 'Windows' },
    { name: 'an empty string', channel: '' },
    { name: 'null', channel: null },
    { name: 'a number', channel: 1 },
    { name: 'a list of channels', channel: ['windows'] },
  ];

  // The saved channel is Windows, so a refusal that fell back to the default would show.
  it.each(unknown)('refuses a change whose channel is $name and changes nothing', async ({ channel }) => {
    const rig = await startRig(await fixtureDirs({}));
    await put(rig, { notifyChannel: 'windows' });

    const response = await put(rig, { notifyBeforeMinutes: 3, notifyChannel: channel });

    const { settings } = await liveOf(rig.app);
    expect({ status: response.status, channel: settings.notifyChannel, minutes: settings.notifyBeforeMinutes }).toEqual({
      status: 400,
      channel: 'windows',
      minutes: 10,
    });
  });
});

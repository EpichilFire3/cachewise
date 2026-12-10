import { afterEach, describe, expect, it } from 'vitest';
import type { LiveSnapshot } from '../server/live';
import type { LiveSettings } from '../server/liveSettings';
import { fixtureDirs } from './jsonl';
import { closeRigs, deadline, liveOf, openEvents, sendJson, startRig, stopRig, type LiveRig } from './liveFixtures';

// Spec Behaviour 26 and 29, Data flow "Control from the tab": the live route (hook route, off by
// default) and the notify hook (off by default, N = 10) persist in a settings file in the cachewise
// home folder, written by the server when the tab changes them through the local API.

afterEach(closeRigs);

type Fields = Pick<LiveSettings, 'hookRoute' | 'notifyOn' | 'notifyMinutes'>;

function fieldsOf(settings: LiveSettings): Fields {
  return { hookRoute: settings.hookRoute, notifyOn: settings.notifyOn, notifyMinutes: settings.notifyMinutes };
}

async function emptyRig(): Promise<LiveRig> {
  return startRig(await fixtureDirs({}));
}

const put = (rig: LiveRig, body: string) => sendJson(rig.app, 'PUT', '/api/live/settings', body);

describe('live settings', () => {
  it('serves the hook route off, the notify hook off and N of 10 by default', async () => {
    const rig = await emptyRig();

    const body = await liveOf(rig.app);

    expect(fieldsOf(body.settings)).toEqual({ hookRoute: false, notifyOn: false, notifyMinutes: 10 });
  });

  it('answers a change with the new settings', async () => {
    const rig = await emptyRig();

    const response = await put(rig, JSON.stringify({ hookRoute: true, notifyOn: true, notifyMinutes: 3 }));

    expect({ status: response.status, settings: fieldsOf((await response.json()) as LiveSettings) }).toEqual({
      status: 200,
      settings: { hookRoute: true, notifyOn: true, notifyMinutes: 3 },
    });
  });

  it('keeps the other settings on a partial change', async () => {
    const rig = await emptyRig();

    const response = await put(rig, JSON.stringify({ notifyMinutes: 3 }));

    expect(fieldsOf((await response.json()) as LiveSettings)).toEqual({ hookRoute: false, notifyOn: false, notifyMinutes: 3 });
  });

  // AC7: the change survives a server restart and a fresh tab shows it.
  it('keeps the changed settings across a server restart', async () => {
    const rig = await emptyRig();
    await put(rig, JSON.stringify({ hookRoute: true, notifyOn: true, notifyMinutes: 3 }));
    stopRig(rig);
    const restarted = await startRig(rig);

    const body = await liveOf(restarted.app);

    expect(fieldsOf(body.settings)).toEqual({ hookRoute: true, notifyOn: true, notifyMinutes: 3 });
  });

  // Data flow "Control from the tab" step 4: the new state is pushed to every open tab.
  it('pushes a settings change to the open tab', async () => {
    const rig = await emptyRig();
    const events = await openEvents(rig.app);
    const pushed = events.next((e) => e.event === 'live' && (JSON.parse(e.data) as LiveSnapshot).settings.notifyMinutes === 3);

    await put(rig, JSON.stringify({ notifyMinutes: 3 }));
    const event = await deadline(2_000, pushed, 'the live event after a settings change');

    expect(fieldsOf((JSON.parse(event.data) as LiveSnapshot).settings)).toEqual({ hookRoute: false, notifyOn: false, notifyMinutes: 3 });
  });

  // HTTP contract: 400 when the body is not an object of the settings fields (Ruling 6: status only).
  const badBodies: { name: string; body: string }[] = [
    { name: 'an array', body: '[]' },
    { name: 'a string', body: '"on"' },
    { name: 'null', body: 'null' },
    { name: 'not JSON', body: 'notify=on' },
    { name: 'a numeric string for N', body: '{"notifyMinutes":"10"}' },
    { name: 'a string for the notify switch', body: '{"notifyOn":"yes"}' },
    { name: 'a number for the hook route', body: '{"hookRoute":1}' },
    { name: 'a null notify switch', body: '{"notifyOn":null}' },
  ];

  it.each(badBodies)('answers 400 to a settings body that is $name', async ({ body }) => {
    const rig = await emptyRig();

    const response = await put(rig, body);

    expect(response.status).toBe(400);
  });

  it('keeps the settings unchanged after a rejected change', async () => {
    const rig = await emptyRig();
    await put(rig, '{"notifyOn":"yes","notifyMinutes":3}');

    const body = await liveOf(rig.app);

    expect(fieldsOf(body.settings)).toEqual({ hookRoute: false, notifyOn: false, notifyMinutes: 10 });
  });
});

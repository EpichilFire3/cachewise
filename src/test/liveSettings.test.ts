import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { LiveSnapshot } from '../server/live';
import type { LiveSettings } from '../server/liveSettings';
import { fixtureDirs, T0 } from './jsonl';
import { closeRigs, deadline, liveOf, openEvents, sendJson, startRig, stopRig, type LiveRig } from './liveFixtures';

// Spec Behaviour 26 and 29, Data flow "Control from the tab": the live route (hook route, off by
// default) and the notify hook (off by default) persist in a settings file in the cachewise home
// folder, written by the server when the tab changes them through the local API. Ticket #27,
// Behaviour 1: M is a whole number of minutes from 1 to 30, default 10. Failure 30: a saved N from
// milestone 2 is ignored and the saved on/off value kept; a saved M outside the range is 10.

afterEach(closeRigs);

type Fields = Pick<LiveSettings, 'hookRoute' | 'notifyOn' | 'notifyBeforeMinutes'>;

function fieldsOf(settings: LiveSettings): Fields {
  return { hookRoute: settings.hookRoute, notifyOn: settings.notifyOn, notifyBeforeMinutes: settings.notifyBeforeMinutes };
}

async function emptyRig(): Promise<LiveRig> {
  return startRig(await fixtureDirs({}));
}

/** The app started over a home folder that already holds this settings file. */
async function savedRig(saved: Record<string, unknown>): Promise<LiveRig> {
  const dirs = await fixtureDirs({});
  await writeFile(join(dirs.homeDir, 'settings.json'), JSON.stringify(saved));
  return startRig(dirs);
}

const put = (rig: LiveRig, body: string) => sendJson(rig.app, 'PUT', '/api/live/settings', body);

describe('live settings', () => {
  it('serves the hook route off, the notify hook off and M of 10 by default', async () => {
    const rig = await emptyRig();

    const body = await liveOf(rig.app);

    expect(fieldsOf(body.settings)).toEqual({ hookRoute: false, notifyOn: false, notifyBeforeMinutes: 10 });
  });

  it('answers a change with the new settings', async () => {
    const rig = await emptyRig();

    const response = await put(rig, JSON.stringify({ hookRoute: true, notifyOn: true, notifyBeforeMinutes: 3 }));

    expect({ status: response.status, settings: fieldsOf((await response.json()) as LiveSettings) }).toEqual({
      status: 200,
      settings: { hookRoute: true, notifyOn: true, notifyBeforeMinutes: 3 },
    });
  });

  it('keeps the other settings on a partial change', async () => {
    const rig = await emptyRig();

    const response = await put(rig, JSON.stringify({ notifyBeforeMinutes: 3 }));

    expect(fieldsOf((await response.json()) as LiveSettings)).toEqual({ hookRoute: false, notifyOn: false, notifyBeforeMinutes: 3 });
  });

  // AC7: the change survives a server restart and a fresh tab shows it.
  it('keeps the changed settings across a server restart', async () => {
    const rig = await emptyRig();
    await put(rig, JSON.stringify({ hookRoute: true, notifyOn: true, notifyBeforeMinutes: 3 }));
    stopRig(rig);
    const restarted = await startRig(rig);

    const body = await liveOf(restarted.app);

    expect(fieldsOf(body.settings)).toEqual({ hookRoute: true, notifyOn: true, notifyBeforeMinutes: 3 });
  });

  // Data flow "Control from the tab" step 4: the new state is pushed to every open tab.
  it('pushes a settings change to the open tab', async () => {
    const rig = await emptyRig();
    const events = await openEvents(rig.app);
    const pushed = events.next((e) => e.event === 'live' && (JSON.parse(e.data) as LiveSnapshot).settings.notifyBeforeMinutes === 3);

    await put(rig, JSON.stringify({ notifyBeforeMinutes: 3 }));
    const event = await deadline(2_000, pushed, 'the live event after a settings change');

    expect(fieldsOf((JSON.parse(event.data) as LiveSnapshot).settings)).toEqual({ hookRoute: false, notifyOn: false, notifyBeforeMinutes: 3 });
  });

  // HTTP contract: 400 when the body is not an object of the settings fields (Ruling 6: status only).
  const badBodies: { name: string; body: string }[] = [
    { name: 'an array', body: '[]' },
    { name: 'a string', body: '"on"' },
    { name: 'null', body: 'null' },
    { name: 'not JSON', body: 'notify=on' },
    { name: 'a numeric string for M', body: '{"notifyBeforeMinutes":"10"}' },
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
    await put(rig, '{"notifyOn":"yes","notifyBeforeMinutes":3}');

    const body = await liveOf(rig.app);

    expect(fieldsOf(body.settings)).toEqual({ hookRoute: false, notifyOn: false, notifyBeforeMinutes: 10 });
  });

  // Failure 31: an M outside 1 to 30 is refused and changes nothing, the valid field beside it included.
  it('refuses a change with an M of 31 and changes nothing', async () => {
    const rig = await emptyRig();

    const response = await put(rig, '{"notifyOn":true,"notifyBeforeMinutes":31}');

    const body = await liveOf(rig.app);
    expect({ accepted: response.ok, settings: fieldsOf(body.settings) }).toEqual({
      accepted: false,
      settings: { hookRoute: false, notifyOn: false, notifyBeforeMinutes: 10 },
    });
  });

  // Failure 30: the saved N is ignored, not converted; the saved on/off value is kept.
  it('reads a milestone 2 file with the hook on and N of 25 as the hook on with M of 10', async () => {
    const rig = await savedRig({ hookRoute: false, notifyOn: true, notifyMinutes: 25, notifyOnSince: T0 });

    const body = await liveOf(rig.app);

    expect(fieldsOf(body.settings)).toEqual({ hookRoute: false, notifyOn: true, notifyBeforeMinutes: 10 });
  });

  // Failure 30: a saved M outside 1 to 30, or not a whole number, is treated as 10.
  const badSaved: { saved: number }[] = [{ saved: 0 }, { saved: 31 }, { saved: 2.5 }];

  it.each(badSaved)('reads a saved M of $saved as 10', async ({ saved }) => {
    const rig = await savedRig({ hookRoute: false, notifyOn: true, notifyBeforeMinutes: saved, notifyOnSince: T0 });

    const body = await liveOf(rig.app);

    expect(fieldsOf(body.settings)).toEqual({ hookRoute: false, notifyOn: true, notifyBeforeMinutes: 10 });
  });
});

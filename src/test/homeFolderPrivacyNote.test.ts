import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SettingsResponse } from '../server/app';
import { Shell } from '../ui/Shell';
import { getJson, loadFixture, removeTempDirs } from './jsonl';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { screenData } from './shellScreens';

// Ticket #41, spec Behaviour 10 and Failure 30: on native Windows, Settings states that the home folder is
// private through the user profile's own permissions, not through file modes. The platform reaches the
// screen as SettingsResponse.isWindows; the sentence is found by the word "profile" from the spec's phrase
// (ledger Ruling 1). The suite runs on POSIX only, so the server's own answer here is not Windows.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** The Settings screen's text, every query seeded, on this platform. */
async function settingsText(isWindows: boolean): Promise<string> {
  const data = (await screenData()).map(([key, value]): [QueryKey, unknown] =>
    key.join('/') === 'settings' ? [key, { ...(value as SettingsResponse), isWindows }] : [key, value],
  );
  return textOf(renderSeeded(data, createElement(Shell, { route: { name: 'settings' } }), NOW));
}

describe('Settings home folder note', () => {
  it('says on native Windows that the home folder is private through the user profile', async () => {
    expect(await settingsText(true)).toMatch(/\bprofile\b/);
  });

  it('says nothing of the user profile off Windows', async () => {
    expect(await settingsText(false)).not.toMatch(/\bprofile\b/);
  });
});

describe('GET /api/settings', () => {
  it('serves isWindows false on this POSIX machine', async () => {
    const loaded = await loadFixture({});

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect(body.isWindows).toBe(false);
  });
});

import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Channel } from '../core/live';
import type { LiveResponse } from '../server/liveRoutes';
import type { WindowsStatus } from '../server/windowsNotify';
import { Shell } from '../ui/Shell';
import { removeTempDirs } from './jsonl';
import { renderSeeded, textIn } from './screens';
import { selectLabelled } from './settingRows';
import { liveResponse, NOW } from './shellFixtures';
import { screenData } from './shellScreens';

// Ticket #41, spec Behaviour 8: Settings offers the Windows notification channel when PowerShell can be
// reached from the server (native Windows, or WSL with powershell.exe found); everywhere else it offers the
// browser channel only. Whether PowerShell is reachable is what GET /api/live/windows serves as `available`
// (notifyChannels.test.ts proves it is false when PowerShell cannot start); the option labels Browser and
// Windows are the ones windowsSettingsScreen.test.ts reads.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const STATUS: WindowsStatus = {
  available: true,
  hasEntry: false,
  hasIcon: false,
  entry: 'HKCU:\\Software\\Example\\entry-qx7',
  iconPath: null,
  removeCommand: 'Remove-Both-qx7',
};

const UNREACHABLE: WindowsStatus = { ...STATUS, available: false };

/** The Settings screen's markup, every query seeded, with this channel saved and this status served. */
async function settingsMarkup(status: WindowsStatus, notifyChannel: Channel): Promise<string> {
  const base = liveResponse([]);
  const live: LiveResponse = { ...base, settings: { ...base.settings, notifyChannel } };
  const data = (await screenData()).map(([key, value]): [QueryKey, unknown] => {
    const name = key.join('/');
    if (name === 'live') return [key, live];
    if (name === 'live/windows') return [key, status];
    return [key, value];
  });
  return renderSeeded(data, createElement(Shell, { route: { name: 'settings' } }), NOW);
}

describe('Settings Channel', () => {
  const saved: { saved: Channel }[] = [{ saved: 'browser' }, { saved: 'windows' }];

  // Spec ui-declutter-and-cache-actions Behaviour 65: "Channel" is plain text when there is one channel, so no select offers one.
  it.each(saved)('is plain text when PowerShell is not reachable and $saved is saved', async ({ saved: channel }) => {
    const markup = await settingsMarkup(UNREACHABLE, channel);

    const offered = [...markup.matchAll(/<option\b[^>]*>[\s\S]*?<\/option>/g)].map((m) => textIn(m[0])).filter((option) => /^(?:browser|windows)$/i.test(option));
    expect({ row: />\s*Channel\s*</.test(markup), offered }).toEqual({ row: true, offered: [] });
  });

  it('is a select of the browser and Windows when PowerShell is reachable', async () => {
    const markup = await settingsMarkup(STATUS, 'browser');

    expect(selectLabelled(markup, 'Channel').options.sort()).toEqual(['Browser', 'Windows']);
  });
});

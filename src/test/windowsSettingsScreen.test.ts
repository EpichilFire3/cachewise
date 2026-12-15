import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Channel } from '../core/live';
import type { LiveResponse } from '../server/liveRoutes';
import type { WindowsStatus } from '../server/windowsNotify';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { fakeNotification, textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';

// Ticket #28, Behaviour 14 and 18 and Failure 32: the channel Settings shows as chosen, and what it says
// about Windows notifications. It names the
// registry entry, the icon file and the command that removes them while either is there, and says nothing
// has been written while neither is. It says when Windows notifications are not available, and that the
// hook is unable to notify only when the browser cannot notify either.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const STATUS: WindowsStatus = {
  available: true,
  hasEntry: true,
  hasIcon: true,
  entry: 'HKCU:\\Software\\Example\\entry-qx7',
  iconPath: 'C:\\Users\\u\\AppData\\Local\\example\\icon-qx7.png',
  removeCommand: 'Remove-Both-qx7',
};

const UNAVAILABLE: WindowsStatus = { ...STATUS, available: false, hasEntry: false, hasIcon: false, iconPath: null };

/** The markup of the hook settings with this channel chosen and this status served. */
function settingsMarkup(status: WindowsStatus, notifyChannel: Channel): string {
  const base = liveResponse([]);
  const live: LiveResponse = { ...base, settings: { ...base.settings, notifyChannel } };
  return renderSeeded(
    [
      [['live'], live],
      [['live', 'windows'], status],
    ],
    createElement(LiveSettings),
    NOW,
  );
}

const settingsText = (status: WindowsStatus): string => textOf(settingsMarkup(status, 'windows'));

describe('channel control', () => {
  const chosen: { channel: Channel; label: string }[] = [
    { channel: 'browser', label: 'Browser' },
    { channel: 'windows', label: 'Windows' },
  ];

  it.each(chosen)('shows $label selected when the saved channel is $channel', ({ channel, label }) => {
    fakeNotification('granted');

    const markup = settingsMarkup(STATUS, channel);

    const control = /Notify channel:[\s\S]*?<\/select>/.exec(markup)?.[0] ?? '';
    const selected = [...control.matchAll(/<option\b[^>]*\sselected=""[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);
    expect(selected).toEqual([label]);
  });
});

describe('what has been written on Windows', () => {
  const written: { name: string; hasEntry: boolean; hasIcon: boolean }[] = [
    { name: 'both are there', hasEntry: true, hasIcon: true },
    { name: 'only the entry is there', hasEntry: true, hasIcon: false },
    { name: 'only the icon file is there', hasEntry: false, hasIcon: true },
  ];

  it.each(written)('names the registry entry, the icon file and the removal command when $name', ({ hasEntry, hasIcon }) => {
    fakeNotification('granted');

    const text = settingsText({ ...STATUS, hasEntry, hasIcon });

    const named = ['hkcu:\\software\\example\\entry-qx7', 'c:\\users\\u\\appdata\\local\\example\\icon-qx7.png', 'remove-both-qx7'];
    expect(named.filter((part) => !text.includes(part))).toEqual([]);
  });

  it('says nothing has been written while neither is there', () => {
    fakeNotification('granted');

    expect(settingsText({ ...STATUS, hasEntry: false, hasIcon: false })).toContain('nothing has been written');
  });

  it('does not say nothing has been written while the entry is there', () => {
    fakeNotification('granted');

    expect(settingsText(STATUS)).not.toContain('nothing has been written');
  });
});

describe('whether the hook can notify', () => {
  it('says Windows notifications are not available and the browser is used', () => {
    fakeNotification('granted');

    const text = settingsText(UNAVAILABLE);

    expect(text).toMatch(/windows notifications are not available/);
    expect(text).toMatch(/browser[^.]* used instead/);
  });

  it('does not say so when they are available', () => {
    fakeNotification('granted');

    expect(settingsText(STATUS)).not.toContain('not available');
  });

  /** A browser with no Notification at all. */
  function noNotification(): void {
    vi.stubGlobal('window', globalThis);
  }

  const unable: { name: string; browser: () => void }[] = [
    { name: 'permission is refused and Windows is not available', browser: () => void fakeNotification('denied') },
    { name: 'the browser has no notifications and Windows is not available', browser: noNotification },
  ];

  it.each(unable)('reads as unable to notify when $name', ({ browser }) => {
    browser();

    expect(settingsText(UNAVAILABLE)).toContain('unable to notify');
  });

  const able: { name: string; browser: () => void; status: WindowsStatus }[] = [
    { name: 'permission is refused and Windows is available', browser: () => void fakeNotification('denied'), status: STATUS },
    { name: 'the browser has no notifications and Windows is available', browser: noNotification, status: STATUS },
    { name: 'permission is granted and Windows is not available', browser: () => void fakeNotification('granted'), status: UNAVAILABLE },
  ];

  it.each(able)('does not read as unable to notify when $name', ({ browser, status }) => {
    browser();

    expect(settingsText(status)).not.toContain('unable to notify');
  });
});

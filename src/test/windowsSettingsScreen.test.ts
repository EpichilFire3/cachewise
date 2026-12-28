import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Channel } from '../core/live';
import type { SettingsResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import type { WindowsStatus } from '../server/windowsNotify';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { getJson, loadFixture, removeTempDirs } from './jsonl';
import { fakeNotification, textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { selectLabelled } from './settingRows';
import { openDiagnostics, saving, sectionOf, visibleMarkup } from './settingsRig';
import { liveResponse, NOW } from './shellFixtures';

// Ticket #28, Behaviour 14 and Failure 32, with spec ui-declutter-and-cache-actions Behaviour 65 and 68: the channel
// Settings shows as chosen in the Channel select, and what it says about Windows notifications. It says when Windows notifications are not available, and that the
// hook is unable to notify only when the browser cannot notify either. Its Diagnostics disclosure, once opened, lists
// what has been written on Windows with the command that removes it.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const ICON_PATH = 'C:\\Users\\u\\AppData\\Local\\example\\icon-qx7.png';

const STATUS: WindowsStatus = {
  available: true,
  hasEntry: true,
  hasIcon: true,
  entry: 'HKCU:\\Software\\Example\\entry-qx7',
  iconPath: ICON_PATH,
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

    expect(selectLabelled(markup, 'Channel').selected).toEqual([label]);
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

describe('what has been written on Windows', () => {
  const NOTHING_WRITTEN = 'nothing has been written for windows notifications yet.';

  /** Which of the Windows texts `text` holds. */
  const holds = (text: string): { entry: boolean; icon: boolean; removal: boolean; nothingLine: boolean } => ({
    entry: text.includes(STATUS.entry.toLowerCase()),
    icon: text.includes(ICON_PATH.toLowerCase()),
    removal: text.includes(STATUS.removeCommand.toLowerCase()),
    nothingLine: text.includes(NOTHING_WRITTEN),
  });

  /** Settings with the Windows channel saved and Diagnostics opened: what is seen in that section, and all the page holds. */
  async function diagnostics(status: WindowsStatus): Promise<{ section: string; page: string; homeDir: string }> {
    fakeNotification('granted');
    const { app, homeDir } = await loadFixture({});
    const settings = await getJson<SettingsResponse>(app, '/api/settings');
    const page = await openMode({ kind: 'working' }, async () => createElement((await import('../ui/screens/Settings')).Settings), NOW, [
      [['live'], saving({ notifyChannel: 'windows' })(liveResponse([]))],
      [['live', 'windows'], status],
      [['settings'], settings],
    ]);
    pages.push(page);
    await openDiagnostics(page);
    return { section: textOf(sectionOf(visibleMarkup(page.markup()), 'diagnostics')), page: textOf(page.markup()), homeDir };
  }

  it('lists the registry entry and the icon file with the removal command in Diagnostics', async () => {
    const { section, page } = await diagnostics(STATUS);

    expect({ ...holds(section), nothingLine: holds(page).nothingLine }).toEqual({ entry: true, icon: true, removal: true, nothingLine: false });
  });

  // While either is there, both are named. The status keeps the icon path when the file is missing.
  const oneOfTwo: { name: string; status: WindowsStatus }[] = [
    { name: 'registry entry', status: { ...STATUS, hasIcon: false } },
    { name: 'icon file', status: { ...STATUS, hasEntry: false } },
  ];

  it.each(oneOfTwo)('names both the registry entry and the icon file with the removal command in Diagnostics when only the $name is there', async ({ status }) => {
    const { section, page } = await diagnostics(status);

    expect({ ...holds(section), nothingLine: holds(page).nothingLine }).toEqual({ entry: true, icon: true, removal: true, nothingLine: false });
  });

  it('says in Diagnostics that nothing has been written when Windows is available and neither exists', async () => {
    const { section, page } = await diagnostics({ ...STATUS, hasEntry: false, hasIcon: false, iconPath: null });

    expect({ ...holds(page), nothingLine: holds(section).nothingLine }).toEqual({ entry: false, icon: false, removal: false, nothingLine: true });
  });

  it('lists nothing and does not say nothing has been written when Windows is not available', async () => {
    const { section, page, homeDir } = await diagnostics(UNAVAILABLE);

    // The home folder shows that Diagnostics did open, so what is missing is not merely still closed.
    expect({ opened: section.includes(homeDir.toLowerCase()), ...holds(page) }).toEqual({ opened: true, entry: false, icon: false, removal: false, nothingLine: false });
  });
});

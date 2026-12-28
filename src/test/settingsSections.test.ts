import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveResponse } from '../server/liveRoutes';
import type { LiveSettings } from '../server/liveSettings';
import { elementsNamed, shapeIn, shapeOf } from './controlRig';
import { settle } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { removeTempDirs } from './jsonl';
import { type MinutesField, mountMinutesField } from './minutesFieldRig';
import { controlLabelled, selectLabelled, switchLabelled } from './settingRows';
import { inDemo, NO_WINDOWS, openLiveSettings, saving, sectionHeadings, sectionOf, settingsMarkup, type SettingsPage } from './settingsRig';
import { HOOK_SNIPPET, POWERSHELL_SNIPPET, STATUS_LINE_SNIPPET } from './setupRig';
import { said } from './statementText';

// Spec ui-declutter-and-cache-actions Behaviour 64 to 66 and 68, Failure 5, 10 and 11: the five sections of Settings and
// their rows. The price table is in settingsPrices.test.ts, Diagnostics in settingsDiagnostics.test.ts, the count of
// words in settingsWords.test.ts, the two Connection rows in statusLineScreens.test.ts. Text is lower case.

const pages: SettingsPage[] = [];
const fields: MinutesField[] = [];

afterEach(async () => {
  for (const { page } of pages.splice(0)) await page.unmount();
  fields.splice(0).forEach((field) => field.unmount());
  // React finishes an unmount on a later tick, with the page still in place.
  await settle();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const WARN = 'Warn me before the cache goes cold';
const INSTANT = 'Instant updates';
const ALERT = 'Alert on unexpected re-reads';

describe('the sections of Settings', () => {
  it('are headed Notifications, Connection, Prices, Display and Diagnostics in that order', async () => {
    const markup = await settingsMarkup();

    expect(sectionHeadings(markup).map((h) => h.text)).toEqual(['notifications', 'connection', 'prices', 'display', 'diagnostics']);
  });

  // Behaviour 66: "Settings holds no snippet." Each snippet of setupRig.ts carries a marker of its own.
  it('hold no snippet', async () => {
    const withSnippets = (live: LiveResponse): LiveResponse => ({ ...live, statusLineSnippet: STATUS_LINE_SNIPPET, hookSnippet: HOOK_SNIPPET, hookSnippetPowerShell: POWERSHELL_SNIPPET });

    const markup = await settingsMarkup({ change: withSnippets });

    expect({ connection: said(sectionOf(markup, 'connection')).includes('set up'), markers: markup.match(/(?:status-line|posix|ps)-form-qx7/g) ?? [] }).toEqual({ connection: true, markers: [] });
  });
});

describe('the Notifications section', () => {
  it('holds its three switches', async () => {
    const section = sectionOf(await settingsMarkup(), 'notifications');

    const kinds = [WARN, INSTANT, ALERT].map((label) => /\stype="checkbox"|\srole="switch"/.test(controlLabelled(section, label)));
    expect(kinds).toEqual([true, true, true]);
  });

  const SWITCHES: { label: string; setting: 'notifyOn' | 'hookRoute' | 'rewriteAlerts' }[] = [
    { label: WARN, setting: 'notifyOn' },
    { label: INSTANT, setting: 'hookRoute' },
    { label: ALERT, setting: 'rewriteAlerts' },
  ];

  const ALL_ON: Partial<LiveSettings> = { notifyOn: true, hookRoute: true, rewriteAlerts: true };
  const ALL_OFF: Partial<LiveSettings> = { notifyOn: false, hookRoute: false, rewriteAlerts: false };

  // Each switch is read with the other two saved the other way, so one that reads another's setting is told apart.
  const states: { label: string; state: string; on: boolean; saved: Partial<LiveSettings> }[] = [
    { label: WARN, state: 'on', on: true, saved: { ...ALL_OFF, notifyOn: true } },
    { label: WARN, state: 'off', on: false, saved: { ...ALL_ON, notifyOn: false } },
    { label: INSTANT, state: 'on', on: true, saved: { ...ALL_OFF, hookRoute: true } },
    { label: INSTANT, state: 'off', on: false, saved: { ...ALL_ON, hookRoute: false } },
    { label: ALERT, state: 'on', on: true, saved: { ...ALL_OFF, rewriteAlerts: true } },
    { label: ALERT, state: 'off', on: false, saved: { ...ALL_ON, rewriteAlerts: false } },
  ];

  it.each(states)('shows "$label" $state when it is saved $state', async ({ label, on, saved }) => {
    const markup = await settingsMarkup({ change: saving(saved) });

    expect(switchLabelled(markup, label)).toEqual({ on, disabled: false });
  });

  it.each(SWITCHES)('saves "$label" on when it is pressed off', async ({ label, setting }) => {
    const opened = await openLiveSettings(ALL_OFF);
    pages.push(opened);

    await opened.press(label);

    expect(opened.saved()[setting]).toBe(true);
  });

  it('says that Instant updates uses the Claude Code hook', async () => {
    expect(said(sectionOf(await settingsMarkup(), 'notifications'))).toContain('uses the claude code hook.');
  });

  // Failure 5: "the Notifications section is headed by "Sample data: these settings are locked.""
  it('starts in the demo with the notice that its settings are locked', async () => {
    const text = said(sectionOf(await settingsMarkup({ change: inDemo }), 'notifications'));

    const notice = text.indexOf('sample data: these settings are locked.');
    expect({ shown: notice >= 0, first: notice < text.indexOf('warn me before the cache goes cold') }).toEqual({ shown: true, first: true });
  });
});

describe('the lead time select', () => {
  const stored: { minutes: number; shown: string }[] = [
    { minutes: 10, shown: '10 min' },
    { minutes: 7, shown: '7 min' },
  ];

  it.each(stored)('shows $shown given a stored lead time of $minutes minutes', async ({ minutes, shown }) => {
    const markup = await settingsMarkup({ change: saving({ notifyBeforeMinutes: minutes }) });

    expect(selectLabelled(sectionOf(markup, 'notifications'), 'Lead time').selected).toEqual([shown]);
  });

  // Failure 10: "shown as its own option and is not changed". Where the option stands in the list is not said.
  it('offers a stored 7 minutes beside the seven and leaves it stored', async () => {
    const field = await mountMinutesField(7);
    fields.push(field);

    await field.rest();

    expect({ options: field.options().sort(), saved: field.saved(), sent: field.sent() }).toEqual({
      options: ['1 min', '2 min', '5 min', '7 min', '10 min', '15 min', '20 min', '30 min'].sort(),
      saved: 7,
      sent: [],
    });
  });
});

describe('the Windows note', () => {
  const NOTE = 'windows notifications are not available';

  it('is not shown with the Browser channel while Windows is unavailable', async () => {
    const text = said(await settingsMarkup({ windows: NO_WINDOWS, change: saving({ notifyChannel: 'browser' }) }));

    expect({ channel: text.includes('channel'), note: text.includes(NOTE) }).toEqual({ channel: true, note: false });
  });

  it('stands under Channel with the alert icon when Windows is chosen and unavailable', async () => {
    const section = sectionOf(await settingsMarkup({ windows: NO_WINDOWS, change: saving({ notifyChannel: 'windows' }) }), 'notifications');

    // The smallest element that holds both the note and an icon.
    const note = elementsNamed(section, ['[a-z][\\w-]*']).filter(({ whole }) => whole.includes('<svg') && said(whole).includes(NOTE)).at(-1);
    const channel = section.search(/>\s*Channel\s*</);
    expect({ icon: shapeIn(note?.whole ?? ''), under: channel >= 0 && channel < section.search(/windows notifications are not available/i) }).toEqual({ icon: shapeOf('triangle-alert'), under: true });
  });
});

describe('the Display section', () => {
  it('holds the Accessible mode switch with its help line', async () => {
    const text = said(sectionOf(await settingsMarkup(), 'display'));

    expect(text).toMatch(/accessible mode\b.*show every detail as text and turn off animation\./);
  });
});

import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { vi } from 'vitest';
import type { PriceFile } from '../core/pricing';
import type { SettingsResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import { type LiveSettings, parsePatch } from '../server/liveSettings';
import type { WindowsStatus } from '../server/windowsNotify';
import { Settings } from '../ui/screens/Settings';
import { fakeClockAndFrames } from './conceptRig';
import { norm, settle } from './detailsRig';
import { type ModePage, openMode } from './displayModeRig';
import { elementsIn, FakeElement, type FakeNode } from './fakePage';
import { headings } from './homeRig';
import { fakeNotification } from './liveFixtures';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';
import { screenData } from './shellScreens';
import { elementAt, elementOf, hides } from './theme';

// Settings (spec ui-declutter-and-cache-actions Behaviour 64 to 68) with every query seeded, its sections, what of
// it is seen before anything is opened, and its switches worked on the fake page. The caller unmounts its pages,
// calls restoreStorage and removeTempDirs, unstubs the globals and restores real timers in its own afterEach.

export const WINDOWS: WindowsStatus = { available: true, hasEntry: false, hasIcon: false, entry: 'HKCU:\\Software\\Example\\entry-qx7', iconPath: null, removeCommand: 'Remove-Both-qx7' };

export const NO_WINDOWS: WindowsStatus = { ...WINDOWS, available: false };

export interface SettingsOptions {
  /** What differs from the live state of shellFixtures.ts. */
  change?: (live: LiveResponse) => LiveResponse;
  windows?: WindowsStatus;
  /** The price table; the shipped one unless given. */
  prices?: PriceFile;
}

/** The live state as the demo server sends it: the flag set and the three switches off (demoMode.test.ts). */
export const inDemo = (live: LiveResponse): LiveResponse => ({ ...live, demo: true, settings: { ...live.settings, hookRoute: false, notifyOn: false, rewriteAlerts: false } });

/** The live state with these settings saved. */
export const saving =
  (settings: Partial<LiveSettings>) =>
  (live: LiveResponse): LiveResponse => ({ ...live, settings: { ...live.settings, ...settings } });

async function settingsData({ change = (live) => live, windows = WINDOWS, prices }: SettingsOptions): Promise<[QueryKey, unknown][]> {
  return (await screenData()).map(([key, value]): [QueryKey, unknown] => {
    const name = key.join('/');
    if (name === 'live') return [key, change(liveResponse([]))];
    if (name === 'live/windows') return [key, windows];
    if (name === 'settings' && prices !== undefined) return [key, { ...(value as SettingsResponse), prices }];
    return [key, value];
  });
}

/** The markup of Settings alone, without the rail. */
export async function settingsMarkup(options: SettingsOptions = {}): Promise<string> {
  return renderSeeded(await settingsData(options), createElement(Settings), NOW);
}

/** The headings of the level "Notifications" has: one for each section. */
export function sectionHeadings(markup: string): ReturnType<typeof headings> {
  const all = headings(markup);
  const first = all.find((h) => h.text === 'notifications');
  if (first === undefined) throw new Error('Settings has no section headed "Notifications"');
  return all.filter((h) => h.level === first.level);
}

/** The markup from a section's heading to the next one's; the name is lower case. */
export function sectionOf(markup: string, name: string): string {
  const all = sectionHeadings(markup);
  const at = all.findIndex((h) => h.text === name);
  const found = all[at];
  if (found === undefined) throw new Error(`Settings has no section headed "${name}"`);
  return markup.slice(found.to, all[at + 1]?.from ?? markup.length);
}

/** What stays of an element that is not seen whole: the summary of a closed disclosure, nothing of a popover, an option not chosen or a hidden element; null when it is seen whole. */
function restOf(openTag: string, whole: () => string): string | null {
  const el = elementOf(openTag);
  if (el.tag === 'details' && !el.attrs.includes('open')) return /<summary\b[\s\S]*?<\/summary>/.exec(whole())?.[0] ?? '';
  if (el.attrs.includes('popover') || (el.tag === 'option' && !el.attrs.includes('selected')) || hides(el)) return '';
  return null;
}

/** The markup a person sees before anything is opened. */
export function visibleMarkup(markup: string): string {
  let out = '';
  let at = 0;
  for (const open of markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)) {
    const from = open.index ?? 0;
    if (from < at) continue;
    const rest = restOf(open[0], () => elementAt(markup, from));
    if (rest === null) continue;
    out += markup.slice(at, from) + rest;
    at = from + elementAt(markup, from).length;
  }
  return out + markup.slice(at);
}

function detailsAround(summary: FakeElement): FakeElement | undefined {
  for (let node: FakeNode | null = summary; node !== null; node = node.parentNode) {
    if (node instanceof FakeElement && node.nodeName === 'DETAILS') return node;
  }
  return undefined;
}

/** Opens the last disclosure of Settings, which is that of its last section, as a click does. */
export async function openDiagnostics(page: ModePage): Promise<void> {
  const opener = elementsIn(page.root).filter((e) => e.nodeName === 'SUMMARY' || (e.nodeName === 'BUTTON' && e.getAttribute('aria-expanded') === 'false')).at(-1);
  if (opener === undefined) throw new Error('Settings has no closed disclosure');
  opener.fire('click');
  // A browser opens the details element of a clicked summary and then sends its toggle.
  const details = opener.nodeName === 'SUMMARY' ? detailsAround(opener) : undefined;
  details?.setAttribute('open', '');
  details?.fire('toggle', undefined, { bubbles: false, oldState: 'closed', newState: 'open' });
  await settle();
}

export interface SettingsPage {
  page: ModePage;
  /** Presses the switch this label names, as a click does. */
  press: (label: string) => Promise<void>;
  /** The settings the stand-in server holds. */
  saved: () => LiveSettings;
}

/** The live settings on the fake page, over a stand-in server that keeps one settings object; notifications are allowed. */
export async function openLiveSettings(settings: Partial<LiveSettings>): Promise<SettingsPage> {
  let live = saving(settings)(liveResponse([]));

  function answerTo(input: unknown, init?: RequestInit): Promise<Response> {
    const path = String(input);
    if (init?.method === 'PUT') {
      const patch = parsePatch(JSON.parse(String(init.body)));
      if (patch === null) return Promise.resolve(Response.json({ error: 'qx7' }, { status: 400 }));
      live = saving(patch)(live);
      return Promise.resolve(Response.json(live.settings));
    }
    if (path.endsWith('/api/live/windows')) return Promise.resolve(Response.json(WINDOWS));
    if (path.endsWith('/api/live')) return Promise.resolve(Response.json(live));
    return Promise.resolve(Response.json({ error: 'qx7' }, { status: 500 }));
  }

  fakeNotification('granted');
  const page = await openMode(
    { kind: 'working' },
    async () => {
      fakeClockAndFrames();
      vi.stubGlobal('fetch', answerTo);
      return createElement((await import('../ui/screens/LiveSettings')).LiveSettings);
    },
    NOW,
    [
      [['live'], live],
      [['live', 'windows'], WINDOWS],
    ],
  );

  return {
    page,
    press: async (name) => {
      const all = elementsIn(page.root);
      const label = all.find((e) => e.nodeName === 'LABEL' && norm(e.textContent).startsWith(norm(name)));
      if (label === undefined) throw new Error(`no label reads "${name}"`);
      const id = label.getAttribute('for');
      const control = (id === null ? elementsIn(label) : all).find((e) => ['INPUT', 'BUTTON'].includes(e.nodeName) && (id === null || e.getAttribute('id') === id));
      if (control === undefined) throw new Error(`the label "${name}" names no switch`);
      // A browser flips a checkbox before it sends the click.
      if (control.nodeName === 'INPUT') control.checked = !control.checked;
      control.focus();
      control.fire('click');
      for (let turn = 0; turn < 5; turn++) {
        await vi.advanceTimersByTimeAsync(10);
        await settle();
      }
    },
    saved: () => live.settings,
  };
}

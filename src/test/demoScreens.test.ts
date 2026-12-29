import type { QueryKey } from '@tanstack/react-query';
import { createElement, Fragment, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveResponse } from '../server/liveRoutes';
import type { Route } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { removeTempDirs } from './jsonl';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { switchLabelled } from './settingRows';
import { NOW } from './shellFixtures';
import { screenData, SCREENS } from './shellScreens';
import { said } from './statementText';

// Ticket #53, spec Behaviour 26: in demo mode the rail shows a "Demo data" label on every screen, and Settings
// shows the hook route, notify and rewrite alert switches off and unchangeable. Spec ui-declutter-and-cache-actions
// Failure 5: one notice heads the Notifications section and every locked switch is disabled. The Shell is drawn with every screen's query seeded (shellScreens.ts); the live query carries the demo
// flag and the switches off, as the demo server serves them (demoMode.test.ts). Ledger Rulings 5 and 6.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

function inDemo(live: LiveResponse): LiveResponse {
  return { ...live, demo: true, settings: { ...live.settings, hookRoute: false, notifyOn: false, rewriteAlerts: false } };
}

/** Every screen's query seeded; in demo mode the live query is the demo server's. */
async function seeded(demo: boolean): Promise<[QueryKey, unknown][]> {
  return (await screenData()).map(([key, value]): [QueryKey, unknown] =>
    demo && key.length === 1 && key[0] === 'live' ? [key, inDemo(value as LiveResponse)] : [key, value],
  );
}

/** The Shell on the route with every query seeded. */
async function screen(route: Route, demo: boolean): Promise<string> {
  return renderSeeded(await seeded(demo), createElement(Shell, { route }), NOW);
}

/**
 * Settings on its own, beside a reader of the page's display mode through useDisplayMode, so that a press
 * observed here is a press of the switch on Settings and not of the one in the rail.
 */
async function settingsBesideMode(): Promise<ReactElement> {
  const { Settings } = await import('../ui/screens/Settings');
  const { useDisplayMode } = await import('../ui/lib/displayMode');
  function ModeReader(): ReactElement {
    return createElement('output', { 'data-mode-read': useDisplayMode() });
  }
  return createElement(Fragment, null, createElement(Settings), createElement(ModeReader));
}

const modeRead = (markup: string): string | null => /\bdata-mode-read="([^"]*)"/.exec(markup)?.[1] ?? null;

/** Settings in demo mode on a fresh page whose browser storage works and holds no mode. */
async function demoSettings(): Promise<ModePage> {
  const page = await openMode({ kind: 'working' }, settingsBesideMode, NOW, await seeded(true));
  pages.push(page);
  return page;
}

const LOCKED = 'sample data: these settings are locked.';

const occurrences = (text: string, words: string): number => text.split(words).length - 1;

describe('demo rail', () => {
  it.each(SCREENS)('shows the Demo data label on $name in demo mode', async ({ route }) => {
    const markup = await screen(route, true);

    expect(textOf(markup)).toContain('demo data');
  });

  it('shows no Demo data label on Sessions on real logs', async () => {
    const markup = await screen({ name: 'sessions' }, false);

    expect(textOf(markup)).not.toContain('demo data');
  });
});

describe('demo Settings', () => {
  it('says once that the settings are locked', async () => {
    const markup = await screen({ name: 'settings' }, true);

    expect(occurrences(said(markup), LOCKED)).toBe(1);
  });

  // The switches of Notifications (Behaviour 65).
  const switches: { label: string }[] = [{ label: 'Warn me before the cache goes cold' }, { label: 'Instant updates' }, { label: 'Alert on unexpected re-reads' }];

  it.each(switches)('draws the switch "$label" off and disabled', async ({ label }) => {
    const markup = await screen({ name: 'settings' }, true);

    expect(switchLabelled(markup, label)).toEqual({ on: false, disabled: true });
  });

  it('says nothing of locked settings on real logs', async () => {
    const markup = await screen({ name: 'settings' }, false);

    expect(said(markup)).not.toContain(LOCKED);
  });
});

// Ticket #53 "while the Accessible mode switch works"; spec Data flow, Demo data 4: "the Accessible mode switch
// works as on real logs". As on real logs (displayModeSwitch.test.ts): one control labelled Accessible mode on
// Settings, and a press turns the page to Accessible and keeps accessible under cachewise.displayMode.
describe('demo Accessible mode switch', () => {
  it('is a control labelled Accessible mode on Settings in demo mode', async () => {
    const page = await demoSettings();

    expect(page.switches()).toBe(1);
  });

  it('turns the page to Accessible when the switch on Settings is pressed in demo mode', async () => {
    const page = await demoSettings();
    const before = modeRead(page.markup());

    await page.press();

    expect({ before, after: modeRead(page.markup()), held: page.held() }).toEqual({ before: 'regular', after: 'accessible', held: 'accessible' });
  });
});

import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveResponse } from '../server/liveRoutes';
import type { Route } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { removeTempDirs } from './jsonl';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { screenData, SCREENS } from './shellScreens';
import { attrOf } from './theme';

// Ticket #53, spec Behaviour 26: in demo mode the rail shows a "Demo data" label on every screen, and Settings
// shows the hook route, notify and rewrite alert switches off and unchangeable, each with the words "Off in demo
// mode". The Shell is drawn with every screen's query seeded (shellScreens.ts); the live query carries the demo
// flag and the switches off, as the demo server serves them (demoMode.test.ts). Ledger Rulings 5 and 6.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

function inDemo(live: LiveResponse): LiveResponse {
  return { ...live, demo: true, settings: { ...live.settings, hookRoute: false, notifyOn: false, rewriteAlerts: false } };
}

/** The Shell on the route with every query seeded; in demo mode the live query is the demo server's. */
async function screen(route: Route, demo: boolean): Promise<string> {
  const data = (await screenData()).map(([key, value]): [QueryKey, unknown] =>
    demo && key.length === 1 && key[0] === 'live' ? [key, inDemo(value as LiveResponse)] : [key, value],
  );
  return renderSeeded(data, createElement(Shell, { route }), NOW);
}

const OFF_IN_DEMO = 'off in demo mode';

const occurrences = (text: string, words: string): number => text.split(words).length - 1;

const checkboxes = (markup: string): string[] => [...markup.matchAll(/<input\b[^>]*>/g)].map((m) => m[0]).filter((tag) => attrOf(tag, 'type') === 'checkbox');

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
  it('says Off in demo mode once for each of the three switches', async () => {
    const markup = await screen({ name: 'settings' }, true);

    expect(occurrences(textOf(markup), OFF_IN_DEMO)).toBe(3);
  });

  it('draws three switches off and disabled', async () => {
    const markup = await screen({ name: 'settings' }, true);

    const disabled = checkboxes(markup).filter((tag) => attrOf(tag, 'disabled') !== undefined);
    expect(disabled.map((tag) => attrOf(tag, 'checked') !== undefined)).toEqual([false, false, false]);
  });

  it('says nothing of demo mode on real logs', async () => {
    const markup = await screen({ name: 'settings' }, false);

    expect(textOf(markup)).not.toContain(OFF_IN_DEMO);
  });
});

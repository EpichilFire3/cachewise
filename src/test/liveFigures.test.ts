import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveCard } from '../ui/components/LiveCard';
import { triggersIn } from './chartTipsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { exampleCard } from './figureScreens';
import { T0 } from './jsonl';
import { MIN } from './replayFixtures';
import { renderSeeded, textIn } from './screens';
import { liveResponse, NOW } from './shellFixtures';
import { said } from './statementText';

// Spec ui-declutter-and-cache-actions Behaviour 3, 4 and 10 (ticket #93) on Live, over the spec's example session of
// 423,152 tokens (figureScreens.ts): its clock times, its percentage, and its cost in Regular and in Accessible.

const pages: ModePage[] = [];

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** The last request, on the 1-hour window, so the cache ends at 18:42:38. */
const LAST = Date.parse('2026-12-05T17:42:38.000Z');

/** What the card shows and what it tells a screen reader. */
function readOf(now: number): string {
  const markup = renderSeeded([], createElement(LiveCard, { card: exampleCard(LAST, now) }), now);
  const spoken = [...markup.matchAll(/\saria-(?:label|valuetext)="([^"]*)"/g)].map((m) => m[1] ?? '');
  return [textIn(markup), ...spoken].join(' ');
}

/** A clock time, with its seconds if it has them; a countdown over 23 minutes is not one. */
const CLOCK = /(?<![\d:])(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?![\d:])/g;

describe('a Live card whose cache ends at 18:42:38', () => {
  const rows: { state: string; now: number }[] = [
    { state: 'warm', now: LAST + 2 * MIN },
    { state: 'cold', now: LAST + 61 * MIN },
  ];

  it.each(rows)('reads 18:42 for every clock time while it is $state', ({ now }) => {
    expect([...new Set(readOf(now).match(CLOCK) ?? [])]).toEqual(['18:42']);
  });

  // Two thirds of the hour are left. Which way it is rounded is not specified, so only a whole number is asked for.
  it('gives the share of its window left as a whole percentage', () => {
    expect(readOf(LAST + 20 * MIN)).toMatch(/(?<![\d.])\d{1,3}% of the 1-hour window left/);
  });
});

async function openLive(mode: 'regular' | 'accessible'): Promise<ModePage> {
  const page = await openMode(
    { kind: 'working', mode },
    async () => createElement((await import('../ui/screens/Live')).Live),
    NOW,
    [[['live'], liveResponse([exampleCard(T0, NOW)])]],
  );
  pages.push(page);
  return page;
}

describe('the cost on Live', () => {
  it('is printed in full in Accessible, with no tooltip trigger on the page', async () => {
    const page = await openLive('accessible');

    expect({ full: said(page.markup()).includes('423,152 tokens ($0.85 to $1.32)'), triggers: triggersIn(page.root).length }).toEqual({ full: true, triggers: 0 });
  });

  it('is one estimate with no range on screen in Regular', async () => {
    const text = said((await openLive('regular')).markup());

    expect({ estimate: text.includes('423k tokens (~$1.06'), ranges: text.match(/\$[\d.,]+ to -?\$[\d.,]+/g) }).toEqual({ estimate: true, ranges: null });
  });
});

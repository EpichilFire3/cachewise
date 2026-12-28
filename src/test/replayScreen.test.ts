import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inMode, unshown, workingsIn } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';

// The line chart, whose points open their tips on hover. What What-if draws, and no longer draws, is in
// replayPanels.test.ts, outlastPanel.test.ts and zonesPanel.test.ts (spec Behaviour 59). A hover is read from the
// chart's popover in Regular on the fake page of displayModeRig.ts.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Chart primitives markup', () => {
  const series = [
    {
      id: 's1',
      label: 'Series one',
      points: [
        { x: 0, y: -1, tip: 'POINT-TIP-A' },
        { x: 10, y: 2, tip: 'POINT-TIP-B' },
      ],
    },
  ];
  const formatX = (x: number) => `${x} min`;
  const formatY = (y: number) => `${y} usd`;

  it("shows every line point's tip as its hover", async () => {
    const chart = async (): Promise<ReactElement> => createElement((await import('../ui/components/LineChart')).LineChart, { title: 'Line', series, formatX, formatY });

    expect(await inMode('regular', chart, async (page) => unshown(await workingsIn(page.root), ['POINT-TIP-A', 'POINT-TIP-B']))).toEqual([]);
  });
});

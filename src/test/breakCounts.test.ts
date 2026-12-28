import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lengthBins, type Break } from '../core/breaks';
import { inMode, unread } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { brk } from './timeAxisRig';
import { costing, responseOf } from './verdictFixtures';

// Spec Behaviour 59: "Given 460 breaks, when the histogram is rendered, then the counts its bars stand for add up to
// 460", with each bar split Warm and Cold.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const COLD: Partial<Break> = { isColdReturn: true, tokens: 40_000 };

const many = (count: number, minutes: number, patch: Partial<Break> = {}): Break[] => Array.from({ length: count }, () => brk(minutes, patch));

describe('the histogram of 460 breaks', () => {
  // From 1.5 minutes to 11.5 hours, 1.5 minutes apart, so every bar and both end slots hold some; every third is cold.
  it('counts each break once, 306 warm and 154 cold', () => {
    const breaks = Array.from({ length: 460 }, (_, k) => brk((k + 1) * 1.5, k % 3 === 0 ? COLD : {}));

    const bins = lengthBins(breaks);

    expect({ warm: bins.reduce((sum, bin) => sum + bin.warm, 0), cold: bins.reduce((sum, bin) => sum + bin.cold, 0) }).toEqual({ warm: 306, cold: 154 });
  });

  // 207 + 146 + 107 = 460, each group of one length and so in one bar.
  it('reads the count of every bar on What-if in Accessible', async () => {
    const breaks = [...many(207, 2), ...many(146, 10, COLD), ...many(107, 90, COLD)];
    const response = responseOf({ ...costing({}, { breaks: 460, sessions: 3 }), breaks });
    const build = async (): Promise<ReactElement> => createElement((await import('../ui/screens/Replay')).Replay);

    expect(await inMode('accessible', build, (page) => unread(page.root, ['207', '146', '107']), [[['replay'], response]])).toEqual([]);
  });
});

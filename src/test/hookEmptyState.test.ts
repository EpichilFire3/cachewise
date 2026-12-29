import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Receipts } from '../core/statusLine';
import type { LiveResponse } from '../server/liveRoutes';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { T0 } from './jsonl';
import { fakeNotification } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { connectionRows } from './settingRows';
import { liveResponse, NOW } from './shellFixtures';

// Spec ui-declutter-and-cache-actions Behaviour 66: "Given no hook post since start, when Settings is rendered, then
// the Hook row reads "Not connected" and links to Setup." The row after a post is in statusLineScreens.test.ts. The
// browser's Notification is faked granted, as statusLineScreens.test.ts does.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const NO_POST: Receipts = { startedAt: T0 - 2 * MIN, hook: null, statusLine: null, firstHookAt: null, firstStatusLineAt: null };

describe('Settings Hook row', () => {
  it('reads Not connected and links to #/setup given no hook received', () => {
    fakeNotification('granted');
    const live: LiveResponse = { ...liveResponse([]), receipts: NO_POST };

    const markup = renderSeeded([[['live'], live]], createElement(LiveSettings), NOW);

    expect(connectionRows(markup).hook).toEqual({ chip: 'not connected', setUp: '#/setup' });
  });
});

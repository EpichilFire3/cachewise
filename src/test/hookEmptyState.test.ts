import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Receipts } from '../core/statusLine';
import type { LiveResponse } from '../server/liveRoutes';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { SEC, T0 } from './jsonl';
import { fakeNotification } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';

// Spec ui-revision Behaviour 23: "No hook received since cachewise started at 00:14" becomes a sentence that says no
// hook is set up or none has fired, and links to the hook section of the Guide ("#/guide/hooks", the bundle's
// section id). Settings may link to that section elsewhere, so the hook line's link is read as one more link there
// with no hook received than with one, the status line receipt absent in both (ledger Ruling 7). The sentence's
// wording is not quoted and carries no marker (Ruling 10). The browser's Notification is faked granted, as
// statusLineScreens.test.ts does.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const STARTED = T0 - 2 * MIN;

function settingsMarkup(receipts: Receipts): string {
  fakeNotification('granted');
  const live: LiveResponse = { ...liveResponse([]), receipts };
  return renderSeeded([[['live'], live]], createElement(LiveSettings), NOW);
}

function hookSectionLinks(markup: string): number {
  return [...markup.matchAll(/<a\b[^>]*href="#\/guide\/hooks"/g)].length;
}

describe('Settings hook line', () => {
  it('links the hook line to #/guide/hooks given no hook received', () => {
    const received = hookSectionLinks(
      settingsMarkup({ startedAt: STARTED, hook: { at: T0 + 5 * SEC, sessionId: 'sess-1', sessionName: 'Compaction study', outcome: 'read early' }, statusLine: null, firstHookAt: null, firstStatusLineAt: null }),
    );

    const none = hookSectionLinks(settingsMarkup({ startedAt: STARTED, hook: null, statusLine: null, firstHookAt: null, firstStatusLineAt: null }));

    expect(none).toBeGreaterThan(received);
  });
});

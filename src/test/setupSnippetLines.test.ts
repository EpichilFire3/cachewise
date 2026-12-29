import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveResponse } from '../server/liveRoutes';
import { clipboardTakes } from './continueRig';
import { closeDemos, demoApp } from './demoRig';
import { restoreStorage } from './displayModeRig';
import { HOUR, T0 } from './jsonl';
import { liveOf } from './liveFixtures';
import { type CodeTabName, openSetup, type SetupPage, snippetElement } from './setupRig';

// Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 87, over the snippets the demo's own server sends. What the
// settings in them do is in statusLineSnippet.test.ts, notifyHook.test.ts and hookSnippetForms.test.ts.

const open: SetupPage[] = [];

afterEach(async () => {
  for (const { page } of open.splice(0)) await page.unmount();
  await closeDemos();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The live state as the demo's server sends it. The server is closed before a page fakes the timers it runs on. */
async function demoLive(): Promise<LiveResponse> {
  const start = T0 + 72 * HOUR;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
  const live = await liveOf((await demoApp(start)).app);
  await closeDemos();
  return live;
}

const SNIPPETS: { what: string; tab: CodeTabName; setting: string; textOf: (live: LiveResponse) => string }[] = [
  { what: 'status line', tab: 'macos / linux', setting: 'statusLine', textOf: (live) => live.statusLineSnippet },
  { what: 'hook', tab: 'macos / linux', setting: 'hooks', textOf: (live) => live.hookSnippet },
  { what: 'PowerShell hook', tab: 'windows', setting: 'hooks', textOf: (live) => live.hookSnippetPowerShell },
];

describe('a snippet the demo serves', () => {
  it.each(SNIPPETS)('has at most 3 lines and one line per top-level setting: $what', async ({ setting, textOf }) => {
    const text = textOf(await demoLive());

    const lines = text.split('\n');
    expect({
      settings: Object.keys(JSON.parse(text) as object),
      over: lines.slice(3),
      naming: lines.filter((line) => line.includes(`"${setting}"`)).length,
    }).toEqual({ settings: [setting], over: [], naming: 1 });
  });
});

describe('Setup in the demo', () => {
  it.each(SNIPPETS)('shows and copies the $what snippet whole', async ({ tab, textOf }) => {
    const live = await demoLive();
    const text = textOf(live);
    const written = clipboardTakes();
    const opened = await openSetup({ live });
    open.push(opened);
    await opened.tab(tab);

    await opened.copy(text);

    expect({ demo: live.demo, lines: snippetElement(opened.page, text).textContent.trim().split('\n').length <= 3, written }).toEqual({ demo: true, lines: true, written: [text] });
  });
});

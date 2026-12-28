import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SettingsResponse } from '../server/app';
import { clipboardTakes } from './continueRig';
import { norm, settle } from './detailsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { elementsIn, FakeElement, type FakeNode } from './fakePage';
import { getJson, loadFixture, removeTempDirs } from './jsonl';
import { fakeNotification } from './liveFixtures';
import { visibleMarkup, WINDOWS } from './settingsRig';
import { liveResponse, NOW } from './shellFixtures';
import { said } from './statementText';

// Spec ui-declutter-and-cache-actions Behaviour 68: "Diagnostics is one closed disclosure holding the home folder as
// labelled values (the path with a copy button, what it holds, who can read it) and the parse report." The home folder
// is the fixture's own; the parse report is told by its count of lines read. A disclosure is a details element or a
// button that says whether it is expanded, whichever Settings draws. Text is lower case.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const LINES_READ = 48_213;
/** The count with or without its comma, or rounded. */
const REPORT = /48,?213|\b48(?:\.2)?k\b/;

interface Diagnostics {
  page: ModePage;
  homeDir: string;
}

async function settings(): Promise<Diagnostics> {
  fakeNotification('granted');
  const { app, homeDir } = await loadFixture({});
  const body = await getJson<SettingsResponse>(app, '/api/settings');
  const page = await openMode({ kind: 'working' }, async () => createElement((await import('../ui/screens/Settings')).Settings), NOW, [
    [['live'], liveResponse([])],
    [['live', 'windows'], WINDOWS],
    [['settings'], { ...body, report: { ...body.report, linesRead: LINES_READ } }],
  ]);
  pages.push(page);
  return { page, homeDir };
}

function detailsAround(summary: FakeElement): FakeElement | undefined {
  for (let node: FakeNode | null = summary; node !== null; node = node.parentNode) {
    if (node instanceof FakeElement && node.nodeName === 'DETAILS') return node;
  }
  return undefined;
}

/** Opens the last disclosure of Settings, which is that of its last section, as a click does. */
async function openDiagnostics(page: ModePage): Promise<void> {
  const opener = elementsIn(page.root).filter((e) => e.nodeName === 'SUMMARY' || (e.nodeName === 'BUTTON' && e.getAttribute('aria-expanded') === 'false')).at(-1);
  if (opener === undefined) throw new Error('Settings has no closed disclosure');
  opener.fire('click');
  // A browser opens the details element of a clicked summary and then sends its toggle.
  const details = opener.nodeName === 'SUMMARY' ? detailsAround(opener) : undefined;
  details?.setAttribute('open', '');
  details?.fire('toggle', undefined, { bubbles: false, oldState: 'closed', newState: 'open' });
  await settle();
}

/** Which of the disclosure's two contents a person sees. */
function seen({ page, homeDir }: Diagnostics): { homeFolder: boolean; report: boolean } {
  const text = said(visibleMarkup(page.markup()));
  return { homeFolder: text.includes(homeDir.toLowerCase()), report: REPORT.test(text) };
}

describe('the Diagnostics disclosure', () => {
  it('draws neither the home folder nor the parse report until it is opened', async () => {
    const opened = await settings();

    expect({ heading: said(visibleMarkup(opened.page.markup())).includes('diagnostics'), ...seen(opened) }).toEqual({ heading: true, homeFolder: false, report: false });
  });

  it("shows the home folder's path and the parse report once opened", async () => {
    const opened = await settings();

    await openDiagnostics(opened.page);

    expect(seen(opened)).toEqual({ homeFolder: true, report: true });
  });

  it("copies the home folder's path", async () => {
    const written = clipboardTakes();
    const { page, homeDir } = await settings();
    await openDiagnostics(page);
    const copy = elementsIn(page.root).filter((e) => e.nodeName === 'BUTTON' && /\bcopy\b/.test(norm(`${e.textContent} ${e.getAttribute('aria-label') ?? ''}`)));

    copy.forEach((button) => button.fire('click'));
    await settle();

    // Settings holds no snippet (Behaviour 66), so the path's is its one copy button.
    expect(written).toEqual([homeDir]);
  });
});

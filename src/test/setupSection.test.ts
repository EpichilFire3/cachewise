import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveResponse } from '../server/liveRoutes';
import { restoreStorage } from './displayModeRig';
import { DEFINITION } from './homeRig';
import { MIN } from './replayFixtures';
import { textIn } from './screens';
import {
  doneState,
  HOOK_SNIPPET,
  hookPosted,
  LATER,
  liveState,
  openSetup,
  POWERSHELL_SNIPPET,
  type SetupOptions,
  type SetupPage,
  statusesOf,
  statusLinePosted,
  stepsOf,
} from './setupRig';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { buttonsIn } from './theme';

// Spec ui-declutter-and-cache-actions Behaviour 33 and 34: Setup's two steps over a stand-in server and its event
// stream (setupRig.ts); and Behaviour 32, what Home ends with. Copying is in
// setupSnippets.test.ts, the server's side in setupReceipts.test.ts. Text is lower case; TZ is pinned.

const open: SetupPage[] = [];

async function setup(options: SetupOptions = {}): Promise<SetupPage> {
  const opened = await openSetup(options);
  open.push(opened);
  return opened;
}

const home = (options: SetupOptions = {}): Promise<SetupPage> => setup({ screen: 'home', ...options });

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  for (const { page } of open.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const NOT_CONNECTED = 'not connected';
const FAILED = /\b(?:could not|couldn't|cannot|can't|failed)\b/;

const occurrences = (text: string, words: string): number => text.split(words).length - 1;

describe('the two steps of Setup', () => {
  it('are headed and numbered in order', async () => {
    const { page } = await setup();

    expect(said(page.markup())).toMatch(/1\. show the cache clock in your status line\b.*\b2\. get a warning before the cache goes cold\b/);
  });

  const snippets: { what: string; step: 'one' | 'two'; marker: string }[] = [
    { what: 'status line', step: 'one', marker: 'status-line-form-qx7' },
    { what: 'hook', step: 'two', marker: 'posix-form-qx7' },
  ];

  it.each(snippets)('show the $what snippet in step $step', async ({ step, marker }) => {
    const steps = stepsOf(await setup());

    expect(textIn(steps[step])).toContain(marker);
  });

  // Ticket #94, spec L1 Behaviour 17: "the tabs "macOS / Linux" and "Windows" when the text has both variants".
  it('show each form of the hook snippet under its own tab', async () => {
    const opened = await setup();
    const shown = (): { posix: boolean; powerShell: boolean } => {
      const text = opened.page.root.textContent;
      return { posix: text.includes(HOOK_SNIPPET), powerShell: text.includes(POWERSHELL_SNIPPET) };
    };

    await opened.tab('macos / linux');
    const posix = shown();
    await opened.tab('windows');

    expect({ posix, windows: shown() }).toEqual({ posix: { posix: true, powerShell: false }, windows: { posix: false, powerShell: true } });
  });

  const facts: { step: 'one' | 'two'; fact: string; marker: RegExp }[] = [
    { step: 'one', fact: 'the settings file', marker: /~\/\.claude\/settings\.json/ },
    { step: 'one', fact: 'the Claude Code version it needs', marker: /\brequires claude code 2\.1\.251\+/ },
    { step: 'two', fact: 'the settings file', marker: /~\/\.claude\/settings\.json/ },
  ];

  it.each(facts)('say $fact in step $step', async ({ step, marker }) => {
    const steps = stepsOf(await setup());

    expect(said(steps[step])).toMatch(marker);
  });

  // Decision #96: step two shows no version badge and no other number in its place; step one keeps its badge.
  it('say no Claude Code version in step two', async () => {
    const opened = await setup();

    expect({
      badges: occurrences(said(opened.page.markup()), 'requires claude code'),
      inStepTwo: said(stepsOf(opened).two).match(/requires claude code|\d+\.\d+/g) ?? [],
    }).toEqual({ badges: 1, inStepTwo: [] });
  });

  it('name the settings file on Windows under the Windows tab of step two', async () => {
    const opened = await setup();

    await opened.tab('windows');

    expect(said(stepsOf(opened).two)).toContain('%userprofile%\\.claude\\settings.json');
  });

  it('say in step one what the status line sends and what it replaces', async () => {
    expect(said(stepsOf(await setup()).one)).toContain(
      "shows the cache clock in claude code's status line and on live cards. sends only the session id and cache reading to this machine. replaces an existing status line.",
    );
  });

  it('say once that cachewise never writes the file', async () => {
    const { page } = await setup();

    expect(occurrences(said(page.markup()), 'cachewise never writes this file; you paste it.')).toBe(1);
  });

  // Behaviour 34: "Setup holds no notification switch and no lead time."
  it('hold no notification switch and no lead time', async () => {
    const opened = await setup();
    const markup = opened.page.markup();

    expect({
      steps: Object.values(stepsOf(opened)).every((step) => step !== ''),
      controls: [...markup.matchAll(/<(?:input|select)\b[^>]*>|\srole="switch"/g)].map((m) => m[0]),
      turnOn: buttonsIn(markup).map(({ inner }) => said(inner)).filter((text) => /\bturn on\b/.test(text)),
      leadTime: said(markup).includes('lead time'),
    }).toEqual({ steps: true, controls: [], turnOn: [], leadTime: false });
  });
});

// Behaviour 32: "Home ends with one primary button, "Connect your sessions (2 steps)", which goes to Setup. Once both
// setup steps are connected it is replaced by a "Connected" chip with a link to Settings. In the demo it is replaced by
// the line "This is sample data. Run cachewise without --demo to connect.""
describe('what Home ends with', () => {
  const CONNECT = 'connect your sessions (2 steps)';
  const SAMPLE = 'this is sample data. run cachewise without --demo to connect.';

  /** The texts of Home's links to Setup, and whether it says it is connected or sample data. */
  function endOf(markup: string): { toSetup: string[]; connected: boolean; sample: boolean } {
    const text = said(markup);
    return {
      toSetup: [...markup.matchAll(/<a\b[^>]*\shref="#\/setup"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => said(m[1] ?? '')),
      connected: /\bconnected\b/.test(text),
      sample: text.includes(SAMPLE),
    };
  }

  const unconnected: { what: string; live: LiveResponse }[] = [
    { what: 'no report yet', live: liveState() },
    { what: 'step one alone connected', live: liveState(statusLinePosted()) },
    { what: 'step two alone connected', live: liveState(hookPosted()) },
  ];

  it.each(unconnected)('is the button to Setup given $what', async ({ live }) => {
    expect(endOf((await home({ live })).page.markup())).toEqual({ toSetup: [CONNECT], connected: false, sample: false });
  });

  const connected: { what: string; live: LiveResponse }[] = [
    { what: 'both steps connected', live: doneState() },
    { what: 'both steps connected and the notification off', live: doneState({}, { notifyOn: false }) },
  ];

  it.each(connected)('is the Connected chip with a link to Settings given $what', async ({ live }) => {
    const markup = (await home({ live })).page.markup();

    expect({ ...endOf(markup), settings: /<a\b[^>]*\shref="#\/settings"/.test(markup) }).toEqual({ toSetup: [], connected: true, sample: false, settings: true });
  });

  const demo: { what: string; live: LiveResponse }[] = [
    { what: 'no post', live: { ...liveState(), demo: true } },
    { what: 'a post to both routes', live: { ...doneState(), demo: true } },
  ];

  it.each(demo)('is the sample-data line in the demo given $what', async ({ live }) => {
    expect(endOf((await home({ live })).page.markup())).toEqual({ toSetup: [], connected: false, sample: true });
  });

  // "Home has no "Where to go next" panel and no snippet."
  it('is no snippet', async () => {
    const { page } = await home();

    expect({ drawn: said(page.markup()).includes(CONNECT), snippet: page.root.textContent.includes('form-qx7') }).toEqual({ drawn: true, snippet: false });
  });
});

describe('the status chip of a step', () => {
  it('reads Not connected on both steps before any report', async () => {
    expect(statusesOf(await setup())).toEqual({ one: NOT_CONNECTED, two: NOT_CONNECTED });
  });

  const firstPosts = [
    { step: 'step one', route: 'the status line route', live: liveState(statusLinePosted()), statuses: { one: 'connected 09:55', two: NOT_CONNECTED } },
    { step: 'step two', route: 'the hook route', live: liveState(hookPosted()), statuses: { one: NOT_CONNECTED, two: 'connected 09:57' } },
  ];

  it.each(firstPosts)('connects only $step when $route gets its first post', async ({ live, statuses }) => {
    const opened = await setup();

    await opened.push(live);

    expect(statusesOf(opened)).toEqual(statuses);
  });

  const laterPosts = [
    { step: 'step one', first: liveState(statusLinePosted()), later: liveState(statusLinePosted({ last: LATER })), statuses: { one: 'connected 09:55', two: NOT_CONNECTED } },
    { step: 'step two', first: liveState(hookPosted()), later: liveState(hookPosted({ last: LATER })), statuses: { one: NOT_CONNECTED, two: 'connected 09:57' } },
  ];

  it.each(laterPosts)('keeps the first time of $step after a later post', async ({ first, later, statuses }) => {
    const opened = await setup({ live: first });

    await opened.push(later);

    expect(statusesOf(opened)).toEqual(statuses);
  });

  // 09:55 in UTC is 15:25 in India.
  it('shows the connection time in the local time zone', async () => {
    vi.stubEnv('TZ', 'Asia/Kolkata');

    expect(statusesOf(await setup({ live: liveState(statusLinePosted()) })).one).toBe('connected 15:25');
  });

  it.each([
    { setting: 'on', hookRoute: true },
    { setting: 'off', hookRoute: false },
  ])('connects step two by a hook post with the hook route $setting', async ({ hookRoute }) => {
    expect(statusesOf(await setup({ live: liveState(hookPosted(), { hookRoute }) })).two).toBe('connected 09:57');
  });

  // Behaviour 33: Setup is two numbered steps, each with its snippet and its chip, whatever is connected.
  it('stands on both steps, their snippets shown, once both are connected and the notification is on', async () => {
    const opened = await setup({ live: doneState() });
    const { one, two } = stepsOf(opened);

    expect({ statuses: statusesOf(opened), statusLine: textIn(one).includes('status-line-form-qx7'), hook: textIn(two).includes('posix-form-qx7') }).toEqual({
      statuses: { one: 'connected 09:55', two: 'connected 09:57' },
      statusLine: true,
      hook: true,
    });
  });

  it('reads Not connected again after cachewise restarts', async () => {
    const opened = await setup({ live: liveState({ ...statusLinePosted(), ...hookPosted() }) });

    await opened.push(liveState({ startedAt: NOW - MIN }));

    expect(statusesOf(opened)).toEqual({ one: NOT_CONNECTED, two: NOT_CONNECTED });
  });
});

describe('the demo', () => {
  const demo = (live: LiveResponse): LiveResponse => ({ ...live, demo: true });

  const rows: { what: string; live: LiveResponse }[] = [
    { what: 'no post', live: demo(liveState()) },
    { what: 'a post to both routes', live: demo(liveState({ ...statusLinePosted(), ...hookPosted() })) },
  ];

  // Behaviour 34: "In the demo both chips read "Sample data" and one line says there is nothing to connect."
  it.each(rows)('shows both steps with sample data and one line that there is nothing to connect given $what', async ({ live }) => {
    const opened = await setup({ live });
    const { one, two } = stepsOf(opened);
    const text = said(opened.page.markup());

    expect({ lines: occurrences(text, 'nothing to connect'), notConnected: text.includes(NOT_CONNECTED), statusLine: textIn(one).includes('status-line-form-qx7'), hook: textIn(two).includes('posix-form-qx7'), statuses: statusesOf(opened) }).toEqual({
      lines: 1,
      notConnected: false,
      statusLine: true,
      hook: true,
      statuses: { one: 'sample data', two: 'sample data' },
    });
  });
});

describe('a live state that is not there', () => {
  it('shows an error and no snippet on Setup when the live state fails', async () => {
    const { page } = await setup({ live: 'fails' });
    const text = said(page.markup());

    expect({ failed: FAILED.test(text), snippet: text.includes('form-qx7') }).toEqual({ failed: true, snippet: false });
  });

  it('shows a loading text on Setup while the live state loads', async () => {
    expect((await setup({ live: 'waits' })).page.markup()).toMatch(/\srole="status"[^>]*>[^<]*[a-z]/i);
  });

  // Failure 2: "the other sections still show".
  it('leaves the definition and the week on Home when the live state fails', async () => {
    const text = said((await home({ live: 'fails' })).page.markup());

    expect({ definition: text.includes(DEFINITION), week: text.includes('no returns in the last 7 days.') }).toEqual({ definition: true, week: true });
  });
});

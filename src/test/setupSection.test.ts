import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Channel } from '../core/live';
import type { LiveResponse } from '../server/liveRoutes';
import { norm } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn } from './fakePage';
import { SECTIONS, sectionHeadings, sectionMarkup, weekOfHome } from './homeRig';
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
  setupOf,
  type SetupOptions,
  type SetupPage,
  statusesOf,
  statusLinePosted,
  stepsOf,
} from './setupRig';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { buttonsIn } from './theme';

// Spec e3-landing-and-setup Behaviour 7, 24, 25 and 28 to 34 and Failure 37, 38, 41 to 43 and 45 to 47: Home's
// "Set up in two steps" over a stand-in server and its event stream (setupRig.ts). Copying is in
// setupSnippets.test.ts, the server's side in setupReceipts.test.ts. Text is lower case; TZ is pinned.

const open: SetupPage[] = [];

async function home(options: SetupOptions = {}): Promise<SetupPage> {
  const opened = await openSetup(options);
  open.push(opened);
  return opened;
}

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

const WAITING = 'waiting for the first report since cachewise started at 09:50';
const TURN_ON = 'turn on the notification';
const DONE_LINE = 'setup is done: status line connected at 09:55, notification on and connected at 09:57.';
const FAILED = /\b(?:could not|couldn't|cannot|can't|failed)\b/;

const settingsLinks = (markup: string): number => [...markup.matchAll(/<a\b[^>]*\shref="#\/settings"/g)].length;

const buttons = (opened: SetupPage): string[] => buttonsIn(setupOf(opened)).map(({ inner }) => said(inner));

const offersTurnOn = (opened: SetupPage): boolean => buttons(opened).some((text) => text.includes(TURN_ON));

describe('Set up in two steps', () => {
  it('sits between the last 7 days and where to go next', async () => {
    const { page } = await home();

    expect(sectionHeadings(page.markup()).map((h) => h.text)).toEqual(SECTIONS);
  });

  it('heads the two steps in order', async () => {
    expect(said(setupOf(await home()))).toMatch(/1\. put the clock in your status line\b.*\b2\. get told before the cache goes cold\b/);
  });

  const snippets: { what: string; step: 'one' | 'two'; marker: string }[] = [
    { what: 'status line', step: 'one', marker: 'status-line-form-qx7' },
    { what: 'hook', step: 'two', marker: 'posix-form-qx7' },
  ];

  it.each(snippets)('shows the $what snippet in its step', async ({ step, marker }) => {
    const steps = stepsOf(await home());

    expect(textIn(steps[step])).toContain(marker);
  });

  it('folds away only the Windows PowerShell snippet under its name', async () => {
    const { page } = await home();
    const folds = elementsIn(page.root)
      .filter((e) => e.nodeName === 'DETAILS')
      .map((fold) => ({
        named: elementsIn(fold).some((e) => e.nodeName === 'SUMMARY' && norm(e.textContent).includes('windows powershell')),
        powerShell: fold.textContent.includes(POWERSHELL_SNIPPET),
        posix: fold.textContent.includes(HOOK_SNIPPET),
      }))
      .filter((fold) => fold.powerShell || fold.posix);

    expect(folds).toEqual([{ named: true, powerShell: true, posix: false }]);
  });

  const facts: { step: 'one' | 'two'; fact: string; marker: RegExp }[] = [
    { step: 'one', fact: 'the settings file', marker: /~\/\.claude\/settings\.json/ },
    { step: 'one', fact: 'the settings file on Windows', marker: /%userprofile%\\\.claude\\settings\.json/ },
    { step: 'one', fact: 'to merge with what is there', marker: /\bmerge/ },
    { step: 'one', fact: 'that cachewise never writes it', marker: /\bnever\b/ },
    { step: 'one', fact: 'that a status line already there is replaced', marker: /\breplac/ },
    { step: 'one', fact: 'the Claude Code version it needs', marker: /\b2\.1\.251\b/ },
    { step: 'two', fact: 'the settings file', marker: /~\/\.claude\/settings\.json/ },
    { step: 'two', fact: 'the settings file on Windows', marker: /%userprofile%\\\.claude\\settings\.json/ },
    { step: 'two', fact: 'to merge with what is there', marker: /\bmerge/ },
    { step: 'two', fact: 'that cachewise never writes it', marker: /\bnever\b/ },
  ];

  it.each(facts)('says $fact in step $step', async ({ step, marker }) => {
    const steps = stepsOf(await home());

    expect(said(steps[step])).toMatch(marker);
  });
});

describe('the link that ends the opening', () => {
  const rows: { what: string; live: LiveResponse | 'waits' | 'fails'; shown: boolean }[] = [
    { what: 'a live state still loading', live: 'waits', shown: true },
    { what: 'a live state that failed', live: 'fails', shown: true },
    { what: 'no report yet', live: liveState(), shown: true },
    { what: 'both steps connected and the notification off', live: doneState({}, { notifyOn: false }), shown: true },
    { what: 'setup done (no link)', live: doneState(), shown: false },
  ];

  it.each(rows)('ends the opening with a link to #/setup given $what', async ({ live, shown }) => {
    const { page } = await home({ live });
    const opening = sectionMarkup(page.markup(), 'cachewise');
    const link = /<a\b[^>]*\shref="#\/setup"[^>]*>([\s\S]*?)<\/a>/.exec(opening);

    expect({ link: said(link?.[1] ?? '') === 'set it up in two steps', last: /before you walk away\.\s*set it up in two steps\b/.test(said(opening)) }).toEqual({ link: shown, last: shown });
  });
});

describe('the status of a step', () => {
  it('waits for the first report of both steps since the server started', async () => {
    expect(statusesOf(await home())).toEqual({ one: WAITING, two: WAITING });
  });

  const firstPosts = [
    { step: 'step one', route: 'the status line route', live: liveState(statusLinePosted()), statuses: { one: 'connected at 09:55', two: WAITING } },
    { step: 'step two', route: 'the hook route', live: liveState(hookPosted()), statuses: { one: WAITING, two: 'connected at 09:57' } },
  ];

  it.each(firstPosts)('connects only $step when $route gets its first post', async ({ live, statuses }) => {
    const opened = await home();

    await opened.push(live);

    expect(statusesOf(opened)).toEqual(statuses);
  });

  const laterPosts = [
    { step: 'step one', first: liveState(statusLinePosted()), later: liveState(statusLinePosted({ last: LATER })), statuses: { one: 'connected at 09:55', two: WAITING } },
    { step: 'step two', first: liveState(hookPosted()), later: liveState(hookPosted({ last: LATER })), statuses: { one: WAITING, two: 'connected at 09:57' } },
  ];

  it.each(laterPosts)('keeps the first time of $step after a later post', async ({ first, later, statuses }) => {
    const opened = await home({ live: first });

    await opened.push(later);

    expect(statusesOf(opened)).toEqual(statuses);
  });

  // 09:55 in UTC is 15:25 in India.
  it('shows the connection time in the local time zone', async () => {
    vi.stubEnv('TZ', 'Asia/Kolkata');

    expect(statusesOf(await home({ live: liveState(statusLinePosted()) })).one).toBe('connected at 15:25');
  });

  it.each([
    { setting: 'on', hookRoute: true },
    { setting: 'off', hookRoute: false },
  ])('connects step two by a hook post with the hook route $setting', async ({ hookRoute }) => {
    expect(statusesOf(await home({ live: liveState(hookPosted(), { hookRoute }) })).two).toBe('connected at 09:57');
  });

  it('waits again after cachewise restarts', async () => {
    const opened = await home({ live: liveState({ ...statusLinePosted(), ...hookPosted() }) });

    await opened.push(liveState({ startedAt: NOW - MIN }));

    const waiting = 'waiting for the first report since cachewise started at 10:01';
    expect(statusesOf(opened)).toEqual({ one: waiting, two: waiting });
  });
});

describe('Turn on the notification', () => {
  it('asks the browser for permission when it was not asked before', async () => {
    const opened = await home({ permission: 'default', answer: 'granted' });

    await opened.press(TURN_ON);

    expect(Notification.permission).toBe('granted');
  });

  // The fake grants any request, so a refusal that still stands was not asked about again.
  it('does not ask again after a refusal', async () => {
    const opened = await home({ permission: 'denied', answer: 'granted' });

    await opened.press(TURN_ON);

    expect(Notification.permission).toBe('denied');
  });

  it('switches on the notify and the hook route settings', async () => {
    const opened = await home({ permission: 'default' });

    await opened.press(TURN_ON);

    expect(opened.settings()).toMatchObject({ notifyOn: true, hookRoute: true });
  });

  it('leaves the settings on and warns when the permission is refused', async () => {
    const opened = await home({ permission: 'default', answer: 'denied' });
    const before = settingsLinks(stepsOf(opened).two);

    await opened.press(TURN_ON);

    const { notifyOn, hookRoute } = opened.settings();
    expect({ notifyOn, hookRoute, warned: settingsLinks(stepsOf(opened).two) > before }).toEqual({ notifyOn: true, hookRoute: true, warned: true });
  });

  it('says the switch could not be saved and leaves the step as it was', async () => {
    const opened = await home({ saves: false });

    await opened.press(TURN_ON);

    const { two } = stepsOf(opened);
    expect({ error: FAILED.test(said(two)) || two.includes('role="alert"'), button: offersTurnOn(opened), status: statusesOf(opened).two, notifyOn: opened.settings().notifyOn }).toEqual({
      error: true,
      button: true,
      status: WAITING,
      notifyOn: false,
    });
  });

  const switches: { shows: string; notify: string; hookRoute: string; settings: { notifyOn: boolean; hookRoute: boolean }; offered: boolean }[] = [
    { shows: 'shows', notify: 'off', hookRoute: 'off', settings: { notifyOn: false, hookRoute: false }, offered: true },
    { shows: 'shows', notify: 'off', hookRoute: 'on', settings: { notifyOn: false, hookRoute: true }, offered: true },
    { shows: 'hides', notify: 'on', hookRoute: 'off', settings: { notifyOn: true, hookRoute: false }, offered: false },
    { shows: 'hides', notify: 'on', hookRoute: 'on', settings: { notifyOn: true, hookRoute: true }, offered: false },
  ];

  it.each(switches)('$shows the Turn on button with notify $notify and the hook route $hookRoute', async ({ settings, offered }) => {
    expect(offersTurnOn(await home({ live: liveState({}, settings) }))).toBe(offered);
  });

  const channels: { channel: Channel; said: boolean }[] = [
    { channel: 'browser', said: true },
    { channel: 'windows', said: false },
  ];

  it.each(channels)('says a tab has to stay open given the $channel channel', async ({ channel, said: told }) => {
    const { two } = stepsOf(await home({ live: liveState({}, { notifyOn: true, notifyChannel: channel }) }));

    expect(/\btab\b[^.]*\bopen\b|\bopen\b[^.]*\btab\b/.test(said(two))).toBe(told);
  });
});

/** The parts of the section that setup done takes away, and those it leaves. */
function shownParts(opened: SetupPage): { done: boolean; steps: boolean; snippets: boolean; link: boolean } {
  const section = setupOf(opened);
  const text = said(section);
  return {
    done: text.includes(DONE_LINE),
    steps: /put the clock in your status line|get told before the cache goes cold/.test(text),
    snippets: /form-qx7/.test(text),
    link: settingsLinks(section) > 0,
  };
}

describe('setup done', () => {
  it('is one line with a link to Settings once setup is done', async () => {
    expect(shownParts(await home({ live: doneState() }))).toEqual({ done: true, steps: false, snippets: false, link: true });
  });

  it('brings the steps back when the notification is switched off', async () => {
    const opened = await home({ live: doneState() });

    await opened.push(doneState({}, { notifyOn: false }));

    expect(shownParts(opened)).toMatchObject({ done: false, steps: true, snippets: true });
  });
});

describe('the demo', () => {
  const DEMO_LINE = 'demo data: nothing to connect here. run cachewise without --demo to set it up for your own sessions.';
  const demo = (live: LiveResponse): LiveResponse => ({ ...live, demo: true });

  const rows: { what: string; live: LiveResponse }[] = [
    { what: 'no post', live: demo(liveState()) },
    { what: 'a post to both routes', live: demo(liveState({ ...statusLinePosted(), ...hookPosted() })) },
  ];

  it.each(rows)('shows both steps with nothing to connect in the demo given $what', async ({ live }) => {
    const opened = await home({ live });
    const text = said(setupOf(opened));

    const statuses = statusesOf(opened);
    expect({ line: text.includes(DEMO_LINE), statusLine: text.includes('status-line-form-qx7'), hook: text.includes('posix-form-qx7'), statuses }).toEqual({
      line: true,
      statusLine: true,
      hook: true,
      statuses: { one: 'nothing to connect in the demo', two: 'nothing to connect in the demo' },
    });
  });

  it('offers neither Copy nor Turn on in the demo', async () => {
    const opened = await home({ live: demo(liveState()) });

    const offered = buttons(opened).filter((text) => /\bcopy\b|\bturn on\b/.test(text));

    expect({ demo: said(setupOf(opened)).includes(DEMO_LINE), offered }).toEqual({ demo: true, offered: [] });
  });
});

describe('warnings', () => {
  const logMentions = (markup: string): number => said(markup).match(/\blogs?\b/g)?.length ?? 0;

  const stepOne = (opened: SetupPage): string => stepsOf(opened).one;
  const stepTwo = (opened: SetupPage): string => stepsOf(opened).two;

  const strangers: { where: string; route: string; part: (opened: SetupPage) => string; known: LiveResponse; unknown: LiveResponse; connected: string }[] = [
    { where: 'under step one', route: 'status line', part: stepOne, known: liveState(statusLinePosted()), unknown: liveState(statusLinePosted({ last: LATER, known: false })), connected: 'connected at 09:55' },
    { where: 'under step two', route: 'hook', part: stepTwo, known: liveState(hookPosted()), unknown: liveState(hookPosted({ last: LATER, known: false })), connected: 'connected at 09:57' },
    { where: 'under the done line', route: 'status line', part: setupOf, known: doneState(), unknown: doneState(statusLinePosted({ last: LATER, known: false })), connected: DONE_LINE },
    { where: 'under the done line', route: 'hook', part: setupOf, known: doneState(), unknown: doneState(hookPosted({ last: LATER, known: false })), connected: DONE_LINE },
  ];

  // The warning is what the section gains when the last post's session is one the log folder does not hold.
  it.each(strangers)('warns $where when the last $route post named a session the log folder lacks', async ({ part, known, unknown, connected }) => {
    const opened = await home({ live: known });
    const before = part(opened);

    await opened.push(unknown);

    const after = part(opened);
    expect({ links: settingsLinks(after) - settingsLinks(before), log: logMentions(after) > logMentions(before), connected: said(after).includes(connected) }).toEqual({ links: 1, log: true, connected: true });
  });

  const step = (notifyChannel: Channel): LiveResponse => liveState({}, { notifyOn: true, notifyChannel });
  const done = (notifyChannel: Channel): LiveResponse => doneState({}, { notifyChannel });

  const browsers: { warns: string; where: string; browser: string; permission: NotificationPermission | 'lacks'; part: (opened: SetupPage) => string; live: (channel: Channel) => LiveResponse; links: number }[] = [
    { warns: 'warns', where: 'under step two', browser: 'a refused permission', permission: 'denied', part: stepTwo, live: step, links: 1 },
    { warns: 'warns', where: 'under step two', browser: 'a browser that lacks notifications', permission: 'lacks', part: stepTwo, live: step, links: 1 },
    { warns: 'warns', where: 'under the done line', browser: 'a refused permission', permission: 'denied', part: setupOf, live: done, links: 1 },
    { warns: 'warns', where: 'under the done line', browser: 'a browser that lacks notifications', permission: 'lacks', part: setupOf, live: done, links: 1 },
    { warns: 'says nothing', where: 'under step two', browser: 'a granted permission', permission: 'granted', part: stepTwo, live: step, links: 0 },
    { warns: 'says nothing', where: 'under the done line', browser: 'a granted permission', permission: 'granted', part: setupOf, live: done, links: 0 },
  ];

  // The warning is the link to Settings the section gains when the notification moves from Windows to the browser.
  it.each(browsers)('$warns $where about notifications given $browser', async ({ permission, part, live, links }) => {
    const opened = await home({ permission, live: live('windows') });
    const before = settingsLinks(part(opened));

    await opened.push(live('browser'));

    expect(settingsLinks(part(opened)) - before).toBe(links);
  });
});

describe('sections that load on their own', () => {
  const WEEK = 'your last 7 days';
  const WEEK_TEXT = 'you did not come back to a waiting session in the last 7 days.';

  it('shows an error and no snippet when the live state fails, and the rest of Home', async () => {
    const opened = await home({ live: 'fails' });
    const text = said(setupOf(opened));

    expect({ failed: FAILED.test(text), snippet: text.includes('form-qx7'), week: said(sectionMarkup(opened.page.markup(), WEEK)).includes(WEEK_TEXT), next: opened.page.markup().includes('href="#/live"') }).toEqual({
      failed: true,
      snippet: false,
      week: true,
      next: true,
    });
  });

  it('shows its own loading text while the live state loads', async () => {
    expect(setupOf(await home({ live: 'waits' }))).toMatch(/\srole="status"[^>]*>[^<]*[a-z]/i);
  });

  it('keeps the steps when the week fails', async () => {
    expect(statusesOf(await home({ week: 'fails' }))).toEqual({ one: WAITING, two: WAITING });
  });

  const empty = [
    { what: 'no log folder', week: weekOfHome({ sessions: 0 }, false) },
    { what: 'no session in the period', week: weekOfHome({ sessions: 0 }) },
  ];

  it.each(empty)('links the week to #/setup given $what', async ({ week }) => {
    const { page } = await home({ week });

    expect(sectionMarkup(page.markup(), WEEK)).toMatch(/<a\b[^>]*\shref="#\/setup"/);
  });
});

import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SettingsResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import { Shell } from '../ui/Shell';
import { restoreStorage } from './displayModeRig';
import { fixtureDirs } from './jsonl';
import { closeRigs, liveOf, snippetCommand, snippetHooks, startRig, textOf, type SnippetHook } from './liveFixtures';
import { renderSeeded } from './screens';
import { connectionRows } from './settingRows';
import { type CodeTabName, HOOK_SNIPPET, openSetup, POWERSHELL_SNIPPET as POWERSHELL_HOOK_SNIPPET, type SetupPage } from './setupRig';
import { liveResponse, NOW } from './shellFixtures';
import { screenData } from './shellScreens';

// Ticket #41, spec Behaviour 6 and 7 and the constraint "Each hook snippet sends the session id and nothing
// else of the hook payload, to 127.0.0.1 and the configured port". Setup offers two hook snippets, under the
// tabs "macOS / Linux" and "Windows" (ticket #94), on every platform; the PowerShell form is a hook
// entry that sets its shell to PowerShell and posts to http://127.0.0.1:<port>/api/hook. Running the
// PowerShell form needs Windows PowerShell, which the POSIX suite does not have (ledger matrix, partial row).

const pages: SetupPage[] = [];

afterEach(async () => {
  for (const { page } of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await closeRigs();
});

/** Any port: buildApp does not listen, it only builds the snippets from it. */
const CONFIGURED_PORT = 47213;

const POSIX_LABEL = 'macos / linux';
const POWERSHELL_LABEL = 'windows';

/** Whether a field of the entry other than its type and command names PowerShell (ledger Ruling 1). */
function setsShellToPowerShell(entry: SnippetHook): boolean {
  return Object.entries(entry)
    .filter(([key]) => key !== 'type' && key !== 'command')
    .some(([, value]) => typeof value === 'string' && /powershell/i.test(value));
}

/**
 * The wait in milliseconds of the connect to 127.0.0.1 and the port whose success is the condition of the `if`
 * holding the request, or null when no such connect guards it.
 */
function connectWaitBeforeRequest(command: string, port: number): number | null {
  const guard = new RegExp(
    `if \\([^{]*?Connect\\w*\\(\\s*'127\\.0\\.0\\.1'\\s*,\\s*${port}\\s*[,)][^{]*?\\.Wait(?:One)?\\(\\s*(\\d+)\\s*\\)[^{]*\\)\\s*\\{[^}]*Invoke-RestMethod`,
  );
  const match = guard.exec(command);
  return match ? Number(match[1]) : null;
}

describe('PowerShell hook snippet', () => {
  // Ledger Ruling 7: both ends of the away gap, as the POSIX form.
  const hookEvents: { hook: string }[] = [{ hook: 'Stop' }, { hook: 'UserPromptSubmit' }];

  it.each(hookEvents)('offers a $hook command hook', async ({ hook }) => {
    const rig = await startRig(await fixtureDirs({}), CONFIGURED_PORT);

    const body = await liveOf(rig.app);

    expect(snippetHooks(body.hookSnippetPowerShell, hook).map((h) => h.type)).toEqual(['command']);
  });

  it.each(hookEvents)("sets the $hook entry's shell to PowerShell", async ({ hook }) => {
    const rig = await startRig(await fixtureDirs({}), CONFIGURED_PORT);

    const body = await liveOf(rig.app);

    expect(snippetHooks(body.hookSnippetPowerShell, hook).map(setsShellToPowerShell)).toEqual([true]);
  });

  it.each(hookEvents)('posts the $hook command to the hook route on 127.0.0.1 and the configured port', async ({ hook }) => {
    const rig = await startRig(await fixtureDirs({}), CONFIGURED_PORT);

    const body = await liveOf(rig.app);

    expect(snippetCommand(body.hookSnippetPowerShell, hook)).toContain(`http://127.0.0.1:${CONFIGURED_PORT}/api/hook`);
  });

  // Spec cachewise-others Behaviour 7 (behaves as the POSIX form does) and cachewise-weekend Behaviour 27 (a
  // stopped server never blocks Claude Code). On Windows a refused connect to 127.0.0.1 takes about 2 s, because
  // the stack resends the SYN after the reset, so a request whose only limit is the 1-second timeout waits that
  // second out on every hook while cachewise is stopped. The POSIX form's stopped-server run cannot reach this
  // form (no PowerShell in the suite), so the command's text is checked: the request is sent only once a connect
  // to 127.0.0.1 and the port has succeeded within a wait of at most half a second.
  it.each(hookEvents)('sends the $hook request only after a connect to the port succeeds within half a second', async ({ hook }) => {
    const rig = await startRig(await fixtureDirs({}), CONFIGURED_PORT);

    const wait = connectWaitBeforeRequest(snippetCommand((await liveOf(rig.app)).hookSnippetPowerShell, hook), CONFIGURED_PORT);

    expect({ guardedByConnect: wait !== null, waitAtMostHalfSecond: wait !== null && wait <= 500 }).toEqual({
      guardedByConnect: true,
      waitAtMostHalfSecond: true,
    });
  });

  it('builds its address from 127.0.0.1 and the configured port whatever the Host header', async () => {
    const { app } = await startRig(await fixtureDirs({}), CONFIGURED_PORT);

    const response = await app.request('http://localhost/api/live', { headers: { host: 'attacker.example:8080' } });

    const snippet = ((await response.json()) as LiveResponse).hookSnippetPowerShell;
    expect({
      loopback: snippetCommand(snippet, 'Stop').includes(`127.0.0.1:${CONFIGURED_PORT}`),
      host: snippet.includes('attacker.example'),
    }).toEqual({ loopback: true, host: false });
  });
});

const POSIX_MARKER = 'posix-form-qx7';
const POWERSHELL_MARKER = 'ps-form-qx7';

const POSIX_SNIPPET = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: POSIX_MARKER }] }] } });
const POWERSHELL_SNIPPET = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: POWERSHELL_MARKER, shell: 'powershell' }] }] } });

/** The markup of Setup or of Settings, every query seeded, with the two snippets above and this platform. */
async function screenMarkup(name: 'setup' | 'settings', isWindows: boolean): Promise<string> {
  const live: LiveResponse = { ...liveResponse([]), hookSnippet: POSIX_SNIPPET, hookSnippetPowerShell: POWERSHELL_SNIPPET };
  const data = (await screenData()).map(([key, value]): [QueryKey, unknown] => {
    const query = key.join('/');
    if (query === 'live') return [key, live];
    if (query === 'settings') return [key, { ...(value as SettingsResponse), isWindows }];
    return [key, value];
  });
  return renderSeeded(data, createElement(Shell, { route: { name } }), NOW);
}

/** The names of the two tabs nearest above the hook snippet, whichever of its forms is shown. */
function hookTabs(markup: string): string[] {
  const at = markup.search(new RegExp(`${POSIX_MARKER}|${POWERSHELL_MARKER}`));
  if (at < 0) throw new Error('Setup shows neither form of the hook snippet');
  return [...markup.slice(0, at).matchAll(/<([a-z]+)\b[^>]*\srole="tab"[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => textOf(m[2] ?? '').trim()).slice(-2);
}

// Ticket #94, spec L1 Behaviour 17: "Its header holds, left to right: the tabs "macOS / Linux" and "Windows" when the
// text has both variants". One form is shown at a time, so each is read with its own tab pressed. Ticket #96, Behaviour 33
// and 66: the snippets are on Setup, and Settings holds none.
describe('Setup hook snippets', () => {
  const labels: { label: CodeTabName }[] = [{ label: POSIX_LABEL }, { label: POWERSHELL_LABEL }];

  it.each(labels)('names the tab $label', async ({ label }) => {
    expect(hookTabs(await screenMarkup('setup', false))).toContain(label);
  });

  it.each(labels)('shows only its own snippet under the tab $label', async ({ label }) => {
    const opened = await openSetup();
    pages.push(opened);

    await opened.tab(label);

    const text = opened.page.root.textContent;
    expect({ posix: text.includes(HOOK_SNIPPET), powershell: text.includes(POWERSHELL_HOOK_SNIPPET) }).toEqual({
      posix: label === POSIX_LABEL,
      powershell: label === POWERSHELL_LABEL,
    });
  });

  const platforms: { isWindows: boolean }[] = [{ isWindows: true }, { isWindows: false }];

  it.each(platforms)('offers both tabs in order when isWindows is $isWindows', async ({ isWindows }) => {
    expect(hookTabs(await screenMarkup('setup', isWindows))).toEqual([POSIX_LABEL, POWERSHELL_LABEL]);
  });

  it('are not on Settings', async () => {
    const markup = await screenMarkup('settings', false);

    expect({ hookRow: connectionRows(markup).hook.setUp, snippet: markup.includes(POSIX_MARKER) || markup.includes(POWERSHELL_MARKER) }).toEqual({ hookRow: '#/setup', snippet: false });
  });
});

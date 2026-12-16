import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SettingsResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import { Shell } from '../ui/Shell';
import { fixtureDirs } from './jsonl';
import { closeRigs, liveOf, snippetCommand, snippetHooks, startRig, textOf, type SnippetHook } from './liveFixtures';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';
import { screenData } from './shellScreens';

// Ticket #41, spec Behaviour 6 and 7 and the constraint "Each hook snippet sends the session id and nothing
// else of the hook payload, to 127.0.0.1 and the configured port". Settings shows two hook snippets, labelled
// "macOS, Linux, WSL, Git Bash" and "Windows PowerShell", on every platform; the PowerShell form is a hook
// entry that sets its shell to PowerShell and posts to http://127.0.0.1:<port>/api/hook. Running the
// PowerShell form needs Windows PowerShell, which the POSIX suite does not have (ledger matrix, partial row).

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await closeRigs();
});

/** Any port: buildApp does not listen, it only builds the snippets from it. */
const CONFIGURED_PORT = 47213;

const POSIX_LABEL = 'macos, linux, wsl, git bash';
const POWERSHELL_LABEL = 'windows powershell';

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

/** The Settings screen's markup, every query seeded, with the two snippets above and this platform. */
async function settingsMarkup(isWindows: boolean): Promise<string> {
  const live: LiveResponse = { ...liveResponse([]), hookSnippet: POSIX_SNIPPET, hookSnippetPowerShell: POWERSHELL_SNIPPET };
  const data = (await screenData()).map(([key, value]): [QueryKey, unknown] => {
    const name = key.join('/');
    if (name === 'live') return [key, live];
    if (name === 'settings') return [key, { ...(value as SettingsResponse), isWindows }];
    return [key, value];
  });
  return renderSeeded(data, createElement(Shell, { route: { name: 'settings' } }), NOW);
}

/** The markup without React's text-node comments, in lower case, so labels and snippets share one string. */
const visible = (markup: string): string => markup.replace(/<!--[\s\S]*?-->/g, '').toLowerCase();

/** Which of the two labels comes last before the marker (ledger Ruling 8). */
function nearestLabel(page: string, marker: string): string {
  const at = page.indexOf(marker);
  if (at < 0) return 'snippet not shown';
  const before = page.slice(0, at);
  const posix = before.lastIndexOf(POSIX_LABEL);
  const powershell = before.lastIndexOf(POWERSHELL_LABEL);
  if (posix < 0 && powershell < 0) return 'no label before it';
  return posix > powershell ? POSIX_LABEL : POWERSHELL_LABEL;
}

describe('Settings hook snippets', () => {
  const labels: { label: string }[] = [{ label: POSIX_LABEL }, { label: POWERSHELL_LABEL }];

  it.each(labels)('names the label $label', async ({ label }) => {
    const text = textOf(await settingsMarkup(false));

    expect(text).toContain(label);
  });

  it('shows each snippet under its own label', async () => {
    const page = visible(await settingsMarkup(false));

    expect({ posix: nearestLabel(page, POSIX_MARKER), powershell: nearestLabel(page, POWERSHELL_MARKER) }).toEqual({
      posix: POSIX_LABEL,
      powershell: POWERSHELL_LABEL,
    });
  });

  const platforms: { isWindows: boolean }[] = [{ isWindows: true }, { isWindows: false }];

  it.each(platforms)('shows both snippets when isWindows is $isWindows', async ({ isWindows }) => {
    const markup = await settingsMarkup(isWindows);

    expect({ posix: markup.includes(POSIX_MARKER), powershell: markup.includes(POWERSHELL_MARKER) }).toEqual({ posix: true, powershell: true });
  });
});

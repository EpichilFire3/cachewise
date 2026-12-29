import { appendFile, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compaction, fixtureDirs, humanPrompt, jsonl, SEC, tempDir } from './jsonl';
import { appendLines, closeRigs, deadline, LIVE_NOW, nextLive, seedSettings, sendJson, startRig, touchSession } from './liveFixtures';
import { dueRig, firedRecord } from './notifyRig';
import { HELPER, installExtension, withOrigin } from './origins';
import { MIN } from './replayFixtures';
import { recordedLines, type Turn } from './requestRecords';
import { alertRig, baseLines, BEFORE, recordingShell, sentinel45k, sentText, switch50k, TITLE } from './rewriteAlertRig';
import { requestLine, SWITCHED_MODEL } from './rewriteTotalsFixtures';
import { customTitle, metaJson, runPaths } from './titles';

// Ticket #39 on the running app, with the Windows channel chosen and PowerShell faked (rewriteAlertRig.ts):
// a new request in a watched session or one of its subagent runs that rewrites at least 20,000 tokens for a
// cause other than expiry or compaction sends one alert; rewrites already in the logs at start, and a request
// seen again, send none; the Rewrite alerts switch off sends none; a session's alerts share one tag that is
// not its notify's; a click opens the session's page in cachewise (ledger Ruling 4). Where a test asserts that
// no alert went out, a later request that does alert (45,000 rewritten tokens) must be the first one sent.
// The clock is frozen at LIVE_NOW and runs on (Date only), as in windowsDelivery.test.ts.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await closeRigs();
});

describe('an alert for a new rewriting request', () => {
  // The Demo: the tool list changed inside the window. 100,000 cached, nothing read, 30,000 written.
  it('names the session, early prefix change, tools and 30,000 rewritten tokens for a tools change inside the window', async () => {
    const firstTurn: Turn = { id: 'msg_1', at: BEFORE + 5 * SEC, startAt: BEFORE, usage: { write5m: 100_000 } };
    const toolsTurn: Turn = { id: 'msg_2', at: LIVE_NOW, startAt: LIVE_NOW - 5 * SEC, usage: { write5m: 30_000 }, shape: 'more tools' };
    const before = recordedLines([firstTurn]);
    const appended = recordedLines([firstTurn, toolsTurn]).slice(before.length);
    const shell = recordingShell();
    const rig = await alertRig('windows', [customTitle(TITLE, 'sess-1'), ...before], BEFORE + 5 * SEC, shell.run);

    await appendLines(rig, LIVE_NOW, ...appended);
    const sent = await deadline(10_000, shell.nth(1), 'the alert');

    const text = sentText(sent);
    // Ticket #73, Behaviour 32 and 33: an early prefix change reads "Start of the prompt changed: <what changed>".
    // Spec ui-declutter Behaviour 2 (ticket #93): a token count is rounded, 30,000 to "30K tokens".
    expect(['compaction study', 'start of the prompt changed', 'tools', '30k tokens'].filter((part) => !text.includes(part))).toEqual([]);
  }, 20_000);

  // Ticket #50, Behaviour 13 quotes the alert of this run: "ship-reviewer: Ship re-review #23 Standards (Compaction study)".
  it('names the subagent run by its agent type, its description and its parent session in brackets', async () => {
    const paths = runPaths('proj-a', 'sess-1', 'agent-r1');
    const dirs = await fixtureDirs({
      [paths.session]: jsonl(customTitle(TITLE, 'sess-1'), requestLine('msg_s0', LIVE_NOW - 2 * MIN, { write5m: 100_000 })),
      [paths.run]: jsonl(requestLine('msg_r0', BEFORE, { write5m: 100_000 })),
      [paths.meta]: metaJson({ description: 'Ship re-review #23 Standards', agentType: 'ship-reviewer' }),
    });
    const runFile = join(dirs.logDir, paths.run);
    await touchSession(dirs, LIVE_NOW - 2 * MIN);
    await utimes(runFile, new Date(BEFORE), new Date(BEFORE));
    await seedSettings(dirs.homeDir, { notifyChannel: 'windows' });
    const shell = recordingShell();
    await startRig(dirs, 0, shell.run);

    await appendFile(runFile, jsonl(requestLine('msg_r1', LIVE_NOW, { write5m: 50_000 }, SWITCHED_MODEL)));
    await utimes(runFile, new Date(LIVE_NOW), new Date(LIVE_NOW));
    const sent = await deadline(10_000, shell.nth(1), 'the alert');

    expect(sentText(sent)).toContain('ship-reviewer: ship re-review #23 standards (compaction study)');
  }, 20_000);

  // After baseLines (100,000 cached). 19,000: reads 81,000 and writes 19,000. Compaction: 50,000 written.
  const silent: { name: string; lines: string[] }[] = [
    { name: '19,000 rewritten tokens', lines: [requestLine('msg_1', LIVE_NOW, { read: 81_000, write5m: 19_000 }, SWITCHED_MODEL)] },
    { name: 'a compaction', lines: [compaction(LIVE_NOW - SEC), requestLine('msg_1', LIVE_NOW, { write5m: 50_000 })] },
  ];

  it.each(silent)('sends no alert for $name', async ({ lines }) => {
    const shell = recordingShell();
    const rig = await alertRig('windows', baseLines(), BEFORE, shell.run);
    const read = nextLive(rig.live, (s) => s.cards[0]?.lastTs === LIVE_NOW);
    await appendLines(rig, LIVE_NOW, ...lines);
    await deadline(6_000, read, 'the live read of the request');

    await appendLines(rig, LIVE_NOW + SEC, sentinel45k(LIVE_NOW + SEC));
    const sent = await deadline(10_000, shell.nth(1), 'the first alert');

    expect(sentText(sent)).toContain('45k tokens');
  }, 25_000);
});

describe('rewrites the server did not see arrive', () => {
  it('sends no alert for a rewrite already in the logs when the server starts', async () => {
    const shell = recordingShell();
    const rig = await alertRig('windows', [...baseLines(), switch50k(LIVE_NOW - 30 * SEC)], LIVE_NOW - 30 * SEC, shell.run);

    await appendLines(rig, LIVE_NOW, sentinel45k(LIVE_NOW));
    const sent = await deadline(10_000, shell.nth(1), 'the first alert');

    const text = sentText(sent);
    expect({ sentinel: text.includes('45k tokens'), old: text.includes('50k tokens') }).toEqual({ sentinel: true, old: false });
  }, 20_000);

  const again: { name: string; lines: string[] }[] = [
    { name: 'the same entry written again', lines: [switch50k(LIVE_NOW)] },
    { name: 'a typed prompt', lines: [humanPrompt(LIVE_NOW + SEC)] },
  ];

  it.each(again)('sends one alert for a request the re-read sees again after $name', async ({ lines }) => {
    const shell = recordingShell();
    const rig = await alertRig('windows', baseLines(), BEFORE, shell.run);
    await appendLines(rig, LIVE_NOW, switch50k(LIVE_NOW));
    await deadline(10_000, shell.nth(1), 'the first alert');
    await appendLines(rig, LIVE_NOW + SEC, ...lines);

    await appendLines(rig, LIVE_NOW + 2 * SEC, sentinel45k(LIVE_NOW + 2 * SEC));
    const sent = await deadline(10_000, shell.nth(2), 'the second alert');

    expect(sentText(sent)).toContain('45k tokens');
  }, 25_000);
});

describe('Rewrite alerts switch', () => {
  // Ledger Ruling 5: the rewrite read while the switch was off sends nothing once it is on again.
  it('sends no alert while the switch is off', async () => {
    const shell = recordingShell();
    const rig = await alertRig('windows', baseLines(), BEFORE, shell.run, { rewriteAlerts: false });
    const read = nextLive(rig.live, (s) => s.cards[0]?.lastTs === LIVE_NOW);
    await appendLines(rig, LIVE_NOW, switch50k(LIVE_NOW));
    await deadline(6_000, read, 'the live read of the request');
    const response = await sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify({ rewriteAlerts: true }));

    await appendLines(rig, LIVE_NOW + SEC, sentinel45k(LIVE_NOW + SEC));
    const sent = await deadline(10_000, shell.nth(1), 'the first alert');

    const text = sentText(sent);
    expect({ status: response.status, sentinel: text.includes('45k tokens'), old: text.includes('50k tokens') }).toEqual({ status: 200, sentinel: true, old: false });
  }, 25_000);
});

describe('replacement on Windows', () => {
  it('gives two alerts of one session the same Windows tag', async () => {
    const shell = recordingShell();
    const rig = await alertRig('windows', baseLines(), BEFORE, shell.run);
    await appendLines(rig, LIVE_NOW, switch50k(LIVE_NOW));
    const older = await deadline(10_000, shell.nth(1), 'the first alert');

    await appendLines(rig, LIVE_NOW + SEC, sentinel45k(LIVE_NOW + SEC));
    const newer = await deadline(10_000, shell.nth(2), 'the second alert');

    expect(newer.tag).toBe(older.tag);
  }, 25_000);

  // dueRig's notify fires on Windows 2.5 s after LIVE_NOW; its session cached 100,000 at END, inside the window.
  it("gives an alert a Windows tag other than the session's notify notification", async () => {
    const shell = recordingShell();
    const rig = await dueRig('windows', shell.run);
    await firedRecord(rig);
    const notify = await deadline(2_000, shell.nth(1), 'the notify send');

    await appendLines(rig, LIVE_NOW + 3 * SEC, requestLine('msg_alert', LIVE_NOW + 3 * SEC, { write5m: 50_000 }, SWITCHED_MODEL));
    const alert = await deadline(10_000, shell.nth(2), 'the alert');

    expect(alert.tag).not.toBe(notify.tag);
  }, 40_000);
});

describe('click on a Windows alert', () => {
  const origins: { name: string; entrypoint: string }[] = [
    { name: 'a session the terminal started', entrypoint: 'cli' },
    { name: 'a session VS Code started, with the helper installed', entrypoint: 'claude-vscode' },
  ];

  it.each(origins)('opens the cachewise detail page for $name', async ({ entrypoint }) => {
    const userHome = await tempDir();
    await installExtension(userHome, HELPER);
    vi.stubEnv('HOME', userHome);
    const lines = [customTitle(TITLE, 'sess-1'), withOrigin(requestLine('msg_0', BEFORE, { write5m: 100_000 }), { cwd: '/home/u/work', entrypoint })];
    const shell = recordingShell();
    const rig = await alertRig('windows', lines, BEFORE, shell.run, {}, 4321);

    await appendLines(rig, LIVE_NOW, switch50k(LIVE_NOW));
    const sent = await deadline(10_000, shell.nth(1), 'the alert');

    expect(decodeURIComponent(sent.launch)).toBe('http://127.0.0.1:4321/#/sessions/sess-1');
  }, 20_000);
});

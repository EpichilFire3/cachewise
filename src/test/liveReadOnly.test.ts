import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { oneSession, readTree, tempDir, writeTree } from './jsonl';
import { closeRigs, LIVE_NOW, seedSettings, sendJson, startRig, stopRig, touchSession, waitingLines } from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec Failure 46 and the technical constraint "read-only over the log folder and the Claude Code
// configuration folder": no settings, hook log, parse cache or hook install is written there. The
// log folder sits at <home>/.claude/projects as in the default layout, HOME points at the same
// temporary home, and the server is driven through every live write it makes: a missed notify on
// start, a settings change, a hook event and a cancel. The clock is frozen at LIVE_NOW and runs on
// from there (Ruling 16); the transcript and its modification time are offsets from it.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await closeRigs();
});

describe('read-only over Claude Code folders', () => {
  it('writes nothing under the Claude Code configuration folder or the log folder while serving the live view', async () => {
    const root = await tempDir();
    const claudeDir = join(root, '.claude');
    const dirs = { logDir: join(claudeDir, 'projects'), homeDir: join(root, '.cachewise') };
    const end = LIVE_NOW - 20 * MIN;
    await writeTree(dirs.logDir, oneSession(...waitingLines(end)));
    await touchSession(dirs, end);
    await writeTree(claudeDir, { 'settings.json': '{}\n' });
    await writeTree(dirs.homeDir, { '.keep': '' });
    await seedSettings(dirs.homeDir, { notifyOn: true, notifyBeforeMinutes: 10 });
    vi.stubEnv('HOME', root);
    const before = await readTree(claudeDir);

    const rig = await startRig(dirs);
    await sendJson(rig.app, 'PUT', '/api/live/settings', JSON.stringify({ hookRoute: true, notifyBeforeMinutes: 30 }));
    await sendJson(rig.app, 'POST', '/api/hook', JSON.stringify({ session_id: 'sess-1', hook_event_name: 'Stop' }));
    await sendJson(rig.app, 'POST', '/api/live/cancel', JSON.stringify({ sessionId: 'sess-1' }));
    stopRig(rig);

    expect(await readTree(claudeDir)).toEqual(before);
  });
});

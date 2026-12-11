import { chmod, lutimes, mkdir, symlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SettingsResponse } from '../server/app';
import { loadHistory } from '../server/history';
import type { LiveSnapshot } from '../server/live';
import { assistant, fixtureDirs, getJson, humanPrompt, jsonl, oneSession, SEC, T0, type Dirs } from './jsonl';
import {
  appendLines,
  closeRigs,
  deadline,
  endTurnAppend,
  LIVE_NOW,
  nextLive,
  sessionDirs,
  startRig,
  workingLines,
  type LiveRig,
} from './liveFixtures';
import { MIN } from './replayFixtures';

// Ticket #17: a file in the log folder that cannot be read is skipped by the history load, the
// server starts over such a folder, and the live view reloads once the file is readable again.
// The clock is frozen at LIVE_NOW and runs on (Date only; timers stay real for the watcher), as in
// liveServer.test.ts.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await closeRigs();
});

/** A log folder holding one readable session, sess-1, and the given path as a link to a file that does not exist. */
async function withDanglingLink(rel: string): Promise<Dirs> {
  const dirs = await fixtureDirs(oneSession(humanPrompt(T0), assistant({ id: 'msg_1', at: T0 + SEC })));
  await symlink(join(dirs.logDir, 'proj-a', 'gone.txt'), join(dirs.logDir, rel));
  return dirs;
}

function sortedIds(sessions: { id: string }[]): string[] {
  return sessions.map((s) => s.id).sort();
}

describe('loadHistory with a file it cannot read', () => {
  // AC2.
  it('loads the readable session beside a dangling transcript link', async () => {
    const dirs = await withDanglingLink('proj-a/sess-2.jsonl');

    const history = await loadHistory(dirs.logDir, dirs.homeDir);

    expect(sortedIds(history.sessions)).toEqual(['sess-1']);
  });

  it('loads the session whose subagent run file is a dangling link', async () => {
    const dirs = await fixtureDirs(oneSession(humanPrompt(T0), assistant({ id: 'msg_1', at: T0 + SEC })));
    const runDir = join(dirs.logDir, 'proj-a', 'sess-1', 'subagents');
    await mkdir(runDir, { recursive: true });
    await symlink(join(runDir, 'gone.txt'), join(runDir, 'agent-a1.jsonl'));

    const history = await loadHistory(dirs.logDir, dirs.homeDir);

    expect(sortedIds(history.sessions)).toEqual(['sess-1']);
  });

  // Ruling 3: a root runner can read a mode-000 file, so only the readable session is asserted.
  it('loads the readable session beside a transcript it has no permission to read', async () => {
    const dirs = await fixtureDirs({
      'proj-a/sess-1.jsonl': jsonl(humanPrompt(T0), assistant({ id: 'msg_1', at: T0 + SEC })),
      'proj-a/sess-2.jsonl': jsonl(humanPrompt(T0), assistant({ id: 'msg_2', at: T0 + SEC })),
    });
    await chmod(join(dirs.logDir, 'proj-a', 'sess-2.jsonl'), 0o000);

    const history = await loadHistory(dirs.logDir, dirs.homeDir);

    expect(history.sessions.map((s) => s.id)).toContain('sess-1');
  });
});

describe('starting the server', () => {
  // Demo: a line holding only null adds one skipped line to the parse report.
  it('counts a null line in the parse report on start', async () => {
    const rig = await startRig(await fixtureDirs(oneSession(humanPrompt(T0), 'null', assistant({ id: 'msg_1', at: T0 + SEC }))));

    const body = await getJson<SettingsResponse>(rig.app, '/api/settings');

    expect(body.report.skipped).toBe(1);
  });

  it('starts with the readable session beside a dangling transcript link', async () => {
    const dirs = await withDanglingLink('proj-a/sess-2.jsonl');

    const rig = await startRig(dirs);

    expect(sortedIds(rig.live.history().sessions)).toEqual(['sess-1']);
  });
});

interface Unreadable {
  rig: LiveRig;
  /** Where the dangling link sess-2.jsonl points; writing it makes the transcript readable. */
  target: string;
  last: number;
}

const waiting = (snapshot: LiveSnapshot): boolean => snapshot.cards.some((c) => c.sessionId === 'sess-1' && c.state === 'waiting');
const showsSess2 = (snapshot: LiveSnapshot): boolean => snapshot.cards.some((c) => c.sessionId === 'sess-2');

/**
 * Ruling 2: a running live view whose reload meets a transcript it cannot read. sess-2.jsonl is a
 * dangling link added together with an append to sess-1; the reload that follows is known to have
 * run once sess-1's card turns waiting.
 */
async function liveWithUnreadableTranscript(): Promise<Unreadable> {
  const last = LIVE_NOW - 2 * MIN;
  const dirs = await sessionDirs(last, ...workingLines(last));
  const rig = await startRig(dirs);
  const link = join(dirs.logDir, 'proj-a', 'sess-2.jsonl');
  const target = join(dirs.logDir, 'proj-a', 'sess-2.target');
  const reloaded = nextLive(rig.live, waiting);
  await symlink(target, link);
  await lutimes(link, new Date(last), new Date(last));
  await appendLines(rig, LIVE_NOW, ...endTurnAppend(LIVE_NOW));
  await deadline(5_000, reloaded, 'the reload that met the unreadable transcript');
  return { rig, target, last };
}

/** Makes the transcript readable: only the link's target is written; the transcript path and link are unchanged. */
async function makeReadable(state: Unreadable): Promise<void> {
  await writeFile(state.target, jsonl(...workingLines(state.last)));
  await utimes(state.target, new Date(state.last), new Date(state.last));
}

describe('live view after a transcript it could not read', () => {
  // AC3: the live state reflects the transcript once it is readable again.
  it('shows a card for the transcript once it becomes readable', async () => {
    const state = await liveWithUnreadableTranscript();
    const shown = nextLive(state.rig.live, showsSess2);

    await makeReadable(state);
    const snapshot = await deadline(5_000, shown, 'the live state after the transcript became readable');

    expect(snapshot.cards.map((c) => c.sessionId).sort()).toEqual(['sess-1', 'sess-2']);
  }, 20_000);

  // AC3: the history is reloaded.
  it('reloads the history with the transcript once it becomes readable', async () => {
    const state = await liveWithUnreadableTranscript();
    const shown = nextLive(state.rig.live, showsSess2);

    await makeReadable(state);
    await deadline(5_000, shown, 'the live state after the transcript became readable');

    expect(sortedIds(state.rig.live.history().sessions)).toEqual(['sess-1', 'sess-2']);
  }, 20_000);

  // AC3 and the Round 1 ruling (Decision #17): a transcript whose stat succeeds and whose read fails
  // (created with mode 000), then made readable by a mode change alone, its modification time and
  // content unchanged. Ruling 7: a runner that can read a mode-000 file (root) never meets the failed
  // read; both waits are armed before the file appears, so that run still ends in the asserted state.
  it('reloads a transcript it had no permission to read once its permission allows the read', async () => {
    const last = LIVE_NOW - 2 * MIN;
    const rig = await startRig(await sessionDirs(last, ...workingLines(last)));
    const file = join(rig.logDir, 'proj-a', 'sess-2.jsonl');
    const reloaded = nextLive(rig.live, waiting);
    const shown = nextLive(rig.live, showsSess2);
    await writeFile(file, jsonl(...workingLines(last)), { mode: 0o000 });
    await utimes(file, new Date(last), new Date(last));
    await appendLines(rig, LIVE_NOW, ...endTurnAppend(LIVE_NOW));
    await deadline(5_000, reloaded, 'the reload that met the transcript it could not read');

    await chmod(file, 0o644);
    const snapshot = await deadline(5_000, shown, 'the live state after the transcript became readable');

    expect(snapshot.cards.map((c) => c.sessionId).sort()).toEqual(['sess-1', 'sess-2']);
    expect(sortedIds(rig.live.history().sessions)).toEqual(['sess-1', 'sess-2']);
  }, 20_000);
});

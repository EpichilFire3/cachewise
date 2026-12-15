import { chmod, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { HookRecord } from '../core/live';
import { appendHookRecord, appendHookRecordSync } from '../server/hookLog';
import { saveSettings, type LiveSettings } from '../server/liveSettings';
import { saveParseCache } from '../server/parseCache';
import { assistant, fixtureDirs, oneSession, T0, tempDir, type Dirs } from './jsonl';
import { closeRigs, startRig } from './liveFixtures';

// Ticket #19 (bug, no spec; the ticket body is the authority). The home folder is private to the
// user, as the Claude Code log folder it is derived from is: the folder 0700 and the files the server
// writes in it (parse-cache.json, settings.json, hook-log.jsonl) 0600, both when the server creates
// them and when an earlier version left them wider (0755 and 0644, as the ticket found them).

afterEach(closeRigs);

const SETTINGS: LiveSettings = { hookRoute: false, notifyOn: true, notifyBeforeMinutes: 10, notifyChannel: 'browser', rewriteAlerts: true, notifyOnSince: T0 };

const RECORD: HookRecord = {
  kind: 'cancelled',
  sessionId: 'sess-1',
  awayStart: T0,
  dueAt: T0 + 600_000,
  at: T0 + 60_000,
  delivered: null,
  tabOpen: null,
  wakeNow: null,
  wakeCold: null,
};

async function modeOf(path: string): Promise<number> {
  return (await stat(path)).mode & 0o777;
}

/** A home folder path that does not exist, in a parent folder that does. */
async function missingHome(): Promise<string> {
  return join(await tempDir(), 'home');
}

describe('a home folder that does not exist', () => {
  const writers: { writer: string; file: string; write: (homeDir: string) => Promise<void> }[] = [
    { writer: 'saveParseCache', file: 'parse-cache.json', write: (homeDir) => saveParseCache(homeDir, {}) },
    { writer: 'saveSettings', file: 'settings.json', write: (homeDir) => saveSettings(homeDir, SETTINGS) },
    { writer: 'appendHookRecord', file: 'hook-log.jsonl', write: (homeDir) => appendHookRecord(homeDir, RECORD) },
    {
      writer: 'appendHookRecordSync',
      file: 'hook-log.jsonl',
      write: (homeDir) => {
        appendHookRecordSync(homeDir, RECORD);
        return Promise.resolve();
      },
    },
  ];

  // AC4: when the server first writes to it, the folder is 0700 and each file written in it 0600.
  it.each(writers)('creates the home folder 0700 and $file 0600 on the first $writer', async ({ file, write }) => {
    const homeDir = await missingHome();

    await write(homeDir);

    expect({ folder: await modeOf(homeDir), file: await modeOf(join(homeDir, file)) }).toEqual({ folder: 0o700, file: 0o600 });
  });

  // AC4 through the server start, which saves the parse cache of the transcript it read.
  it('creates the home folder 0700 with every file 0600 when the server starts', async () => {
    const dirs = await fixtureDirs(oneSession(assistant({ id: 'msg_1', at: T0 })));
    const homeDir = await missingHome();

    await startRig({ logDir: dirs.logDir, homeDir });

    const names = await readdir(homeDir);
    const fileModes = [...new Set(await Promise.all(names.map((name) => modeOf(join(homeDir, name)))))];
    expect({ folder: await modeOf(homeDir), fileModes }).toEqual({ folder: 0o700, fileModes: [0o600] });
  });
});

describe('a home folder an earlier version left with wider modes', () => {
  /** The home folder 0755 holding the three files 0644, each a valid file of its kind. */
  async function earlierHome(): Promise<Dirs> {
    const dirs = await fixtureDirs({});
    const files: Record<string, string> = {
      'parse-cache.json': '{}',
      'settings.json': JSON.stringify(SETTINGS),
      'hook-log.jsonl': `${JSON.stringify(RECORD)}\n`,
    };
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(dirs.homeDir, name), content);
      await chmod(join(dirs.homeDir, name), 0o644);
    }
    await chmod(dirs.homeDir, 0o755);
    return dirs;
  }

  const rows: { name: string; rel: string; modeText: string; mode: number }[] = [
    { name: 'the home folder', rel: '.', modeText: '0700', mode: 0o700 },
    { name: 'parse-cache.json', rel: 'parse-cache.json', modeText: '0600', mode: 0o600 },
    { name: 'settings.json', rel: 'settings.json', modeText: '0600', mode: 0o600 },
    { name: 'hook-log.jsonl', rel: 'hook-log.jsonl', modeText: '0600', mode: 0o600 },
  ];

  // AC5: when the server starts, the earlier folder and files are narrowed to 0700 and 0600.
  it.each(rows)('narrows $name to $modeText when the server starts', async ({ rel, mode }) => {
    const dirs = await earlierHome();

    await startRig(dirs);

    expect(await modeOf(join(dirs.homeDir, rel))).toBe(mode);
  });
});

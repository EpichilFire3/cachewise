import { utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PARSER_VERSION, parseTranscript } from '../core/transcript';
import { loadHistory } from '../server/history';
import { loadParseCache, lookup, saveParseCache, type ParseCache } from '../server/parseCache';
import { assistant, fixtureDirs, HOUR, jsonl, loadFixture, readTree, removeTempDirs, SEC, T0 } from './jsonl';

afterEach(removeTempDirs);

// Two session files, no subagent runs (Ruling 13).
const twoSessions = {
  'proj-a/sess-1.jsonl': jsonl(assistant({ id: 'msg_1', at: T0 })),
  'proj-b/sess-2.jsonl': jsonl(assistant({ id: 'msg_2', at: T0 + HOUR })),
};

describe('parse cache across starts', () => {
  it('reads every transcript on a first start', async () => {
    const loaded = await loadFixture(twoSessions);

    expect({ filesRead: loaded.history.filesRead, filesTotal: loaded.history.filesTotal }).toEqual({ filesRead: 2, filesTotal: 2 });
  });

  it('reads no transcript on a second start with unchanged files', async () => {
    const { logDir, homeDir } = await loadFixture(twoSessions);

    const second = await loadHistory(logDir, homeDir);

    expect({ filesRead: second.filesRead, filesTotal: second.filesTotal }).toEqual({ filesRead: 0, filesTotal: 2 });
  });

  it('reads again a transcript whose modification time changed', async () => {
    const { logDir, homeDir } = await loadFixture(twoSessions);
    const moved = new Date('2026-12-06T00:00:00.000Z');
    await utimes(join(logDir, 'proj-a/sess-1.jsonl'), moved, moved);

    const second = await loadHistory(logDir, homeDir);

    expect(second.filesRead).toBe(1);
  });

  it('reads every transcript again when the cache holds another parser version', async () => {
    const { logDir, homeDir } = await loadFixture(twoSessions);
    const cache = await loadParseCache(homeDir);
    const otherVersion: ParseCache = Object.fromEntries(
      Object.entries(cache).map(([path, entry]) => [path, { ...entry, parsed: { ...entry.parsed, parserVersion: PARSER_VERSION + 1 } }]),
    );
    await saveParseCache(homeDir, otherVersion);

    const second = await loadHistory(logDir, homeDir);

    expect(second.filesRead).toBe(2);
  });

  it('reads every transcript again when the parse cache is corrupt', async () => {
    const { logDir, homeDir } = await loadFixture(twoSessions);
    for (const rel of Object.keys(await readTree(homeDir))) {
      await writeFile(join(homeDir, rel), '{"corrupt');
    }

    const second = await loadHistory(logDir, homeDir);

    expect(second.filesRead).toBe(2);
  });

  it('never writes under the log folder', async () => {
    const dirs = await fixtureDirs(twoSessions);
    const before = await readTree(dirs.logDir);

    await loadHistory(dirs.logDir, dirs.homeDir);

    expect(await readTree(dirs.logDir)).toEqual(before);
  });
});

describe('parse cache lookup', () => {
  const PATH = '/logs/proj-a/sess-1.jsonl';
  const parsed = parseTranscript(jsonl(assistant({ id: 'msg_1', at: T0 }), assistant({ id: 'msg_2', at: T0 + 10 * SEC })));

  it('lookup returns the cached numbers for the same path, modification time and parser version', () => {
    const cache: ParseCache = { [PATH]: { mtimeMs: 1000, parsed } };

    expect(lookup(cache, PATH, 1000)).toEqual(parsed);
  });

  const missRows: { name: string; cache: ParseCache; path: string; mtimeMs: number }[] = [
    {
      name: 'for another parser version',
      cache: { [PATH]: { mtimeMs: 1000, parsed: { ...parsed, parserVersion: PARSER_VERSION + 1 } } },
      path: PATH,
      mtimeMs: 1000,
    },
    { name: 'for another modification time', cache: { [PATH]: { mtimeMs: 1000, parsed } }, path: PATH, mtimeMs: 2000 },
    { name: 'for another path', cache: { [PATH]: { mtimeMs: 1000, parsed } }, path: '/logs/proj-a/sess-2.jsonl', mtimeMs: 1000 },
  ];

  it.each(missRows)('lookup misses $name', ({ cache, path, mtimeMs }) => {
    expect(lookup(cache, path, mtimeMs)).toBeNull();
  });
});

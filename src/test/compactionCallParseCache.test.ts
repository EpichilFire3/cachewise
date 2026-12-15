import { afterEach, describe, expect, it } from 'vitest';
import type { ParsedFile } from '../core/transcript';
import type { SessionDetailResponse } from '../server/app';
import { loadHistory } from '../server/history';
import { loadParseCache, saveParseCache, type ParseCache } from '../server/parseCache';
import { coldLines, warmLines } from './compactionCallFixtures';
import { detailPath, fixtureDirs, getJson, jsonl, loadDirs, loadFixture, PRIVATE, readTree, removeTempDirs, type Dirs, type Loaded } from './jsonl';

// Ticket #38 criterion 10. Two session files, each with a compaction line that carries its numbers and
// transcript text marked PRIVATE. A parse cache written before this change is version 4 with no compactions
// field (Ruling S11).

afterEach(removeTempDirs);

const twoSessions = {
  'proj-a/sess-1.jsonl': jsonl(...warmLines()),
  'proj-b/sess-2.jsonl': jsonl(...coldLines()),
};

/** A parse as the parser before this change cached it: version 4, no compactions field. */
type OlderParse = Omit<ParsedFile, 'compactions'>;

function older(parsed: ParsedFile): OlderParse {
  const { compactions: _dropped, ...rest } = parsed;
  return { ...rest, parserVersion: 4 };
}

/** The log folder, with a parse cache as the parser before this change wrote it. */
async function withOlderCache(): Promise<Dirs> {
  const dirs = await fixtureDirs(twoSessions);
  await loadHistory(dirs.logDir, dirs.homeDir);
  const cache = await loadParseCache(dirs.homeDir);
  const old: Record<string, { mtimeMs: number; parsed: OlderParse }> = Object.fromEntries(
    Object.entries(cache).map(([path, entry]) => [path, { ...entry, parsed: older(entry.parsed) }]),
  );
  // The old format is not a ParseCache under the current type (compactions is required); it is written as-is.
  await saveParseCache(dirs.homeDir, old as ParseCache);
  return dirs;
}

describe('a parse cache written before compaction calls', () => {
  it('reads every cached transcript again', async () => {
    const dirs = await withOlderCache();

    const restarted = await loadHistory(dirs.logDir, dirs.homeDir);

    expect(restarted.filesRead).toBe(2);
  });

  it('gives the compaction its call after reading the transcript again', async () => {
    const restarted = await loadDirs(await withOlderCache());

    const body = await getJson<SessionDetailResponse>(restarted.app, detailPath('sess-1'));

    expect((body.compactionCalls ?? []).map((entry) => entry.call.contextTokens)).toEqual([150_000]);
  });

  it('reads the transcripts only once', async () => {
    const dirs = await withOlderCache();
    await loadHistory(dirs.logDir, dirs.homeDir);

    const third = await loadHistory(dirs.logDir, dirs.homeDir);

    expect(third.filesRead).toBe(0);
  });
});

describe('no transcript text', () => {
  const parseCacheText = async (loaded: Loaded): Promise<string> => Object.values(await readTree(loaded.homeDir)).join('\n');
  const endpointText =
    (path: string) =>
    async (loaded: Loaded): Promise<string> =>
      (await loaded.app.request(path)).text();

  // Ruling S14: the endpoints the bundle names.
  const rows: { place: string; read: (loaded: Loaded) => Promise<string> }[] = [
    { place: 'the parse cache', read: parseCacheText },
    { place: 'GET /api/sessions', read: endpointText('/api/sessions') },
    { place: 'GET /api/sessions/:id', read: endpointText(detailPath('sess-1')) },
    { place: 'GET /api/replay', read: endpointText('/api/replay') },
  ];

  it.each(rows)("keeps the compaction's transcript text out of $place", async ({ read }) => {
    const loaded = await loadFixture(twoSessions);

    expect(await read(loaded)).not.toContain(PRIVATE);
  });
});

import { afterEach, describe, expect, it } from 'vitest';
import { PARSER_VERSION } from '../core/transcript';
import { loadHistory, type History } from '../server/history';
import { loadParseCache, saveParseCache, type ParseCache } from '../server/parseCache';
import { assistant, HOUR, jsonl, loadFixture, removeTempDirs, T0, type Files } from './jsonl';
import { withOrigin } from './origins';

// Ticket #50, data flow "project name" step 1 and acceptance criterion 8: the parser keeps each log's working
// folders in the parse cache, whose format version moves, so every log is parsed once more after the update and
// then served from the parse cache again. A cache the previous release wrote is modelled as this one's entries at
// the parser version before it with no working folder kept (ledger Ruling: the spec gives no version number).
// Neither log folder is the encoded form of a recorded cwd, so each project is named from its session's cwd.

afterEach(removeTempDirs);

const TWO_PROJECTS: Files = {
  'proj-a/sess-1.jsonl': jsonl(withOrigin(assistant({ id: 'msg_1', at: T0 }), { cwd: '/home/a/jsonrag' })),
  'proj-b/sess-2.jsonl': jsonl(withOrigin(assistant({ id: 'msg_2', at: T0 + HOUR }), { cwd: '/home/a/tokenlab' })),
};

/** Rewrites the parse cache as the previous parser version left it: same files and times, no working folders. */
async function cachedByThePreviousParser(homeDir: string): Promise<void> {
  const cache = await loadParseCache(homeDir);
  const previous: ParseCache = Object.fromEntries(
    Object.entries(cache).map(([path, entry]) => [path, { ...entry, parsed: { ...entry.parsed, cwds: [], parserVersion: PARSER_VERSION - 1 } }]),
  );
  await saveParseCache(homeDir, previous);
}

const projects = (history: History): string[] => history.sessions.map((s) => s.project).sort();

describe('parse cache after the update', () => {
  it('reads once more every log the previous parser version cached', async () => {
    const { logDir, homeDir } = await loadFixture(TWO_PROJECTS);
    await cachedByThePreviousParser(homeDir);

    const updated = await loadHistory(logDir, homeDir);

    expect({ filesRead: updated.filesRead, filesTotal: updated.filesTotal }).toEqual({ filesRead: 2, filesTotal: 2 });
  });

  it('names the projects from their working folders after the re-read', async () => {
    const { logDir, homeDir } = await loadFixture(TWO_PROJECTS);
    await cachedByThePreviousParser(homeDir);

    const updated = await loadHistory(logDir, homeDir);

    expect(projects(updated)).toEqual(['jsonrag', 'tokenlab']);
  });

  it('serves every log from the parse cache on the start after the re-read', async () => {
    const { logDir, homeDir } = await loadFixture(TWO_PROJECTS);
    await cachedByThePreviousParser(homeDir);
    await loadHistory(logDir, homeDir);

    const next = await loadHistory(logDir, homeDir);

    expect(next.filesRead).toBe(0);
  });

  // The working folders come back out of the cache: no log is read, and the names still come from them.
  it('names the projects from the parse cache on a start that reads no log', async () => {
    const { logDir, homeDir } = await loadFixture(TWO_PROJECTS);

    const second = await loadHistory(logDir, homeDir);

    expect({ filesRead: second.filesRead, projects: projects(second) }).toEqual({ filesRead: 0, projects: ['jsonrag', 'tokenlab'] });
  });
});

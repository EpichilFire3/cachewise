import { afterEach, describe, expect, it } from 'vitest';
import type { RawRequest } from '../core/transcript';
import { loadHistory } from '../server/history';
import { loadParseCache, saveParseCache, type ParseCache } from '../server/parseCache';
import { detailPath, fixtureDirs, loadDirs, loadFixture, oneSession, onlySessionDetail, PRIVATE, readTree, removeTempDirs, SEC, T0, type Dirs, type Loaded } from './jsonl';
import { FP, recordedLines } from './requestRecords';

afterEach(removeTempDirs);

// Spec m4 Failure 25 and the technical constraint "only numbers and labels leave the parser". The
// fixture: two recorded requests a minute apart, the second with one more tool, so its rewrite is an
// early prefix change of the tools. Every text field carries PRIVATE, every fingerprint carries FP.

const recorded = oneSession(
  ...recordedLines([
    { id: 'msg_1', at: T0 + 5 * SEC, startAt: T0, usage: { write5m: 100_000 } },
    { id: 'msg_2', at: T0 + 65 * SEC, startAt: T0 + 60 * SEC, usage: { write5m: 100_000 }, shape: 'more tools' },
  ]),
);

/** A request as the parser before this change cached it: no start time, no changed parts, no miss reason. */
function older(r: RawRequest): RawRequest {
  return { ts: r.ts, model: r.model, input: r.input, read: r.read, write5m: r.write5m, write1h: r.write1h, writeUnsplit: r.writeUnsplit, output: r.output, stop: r.stop, segment: r.segment };
}

/** The log folder, with a parse cache as the parser before this change (version 3, Ruling 7) wrote it. */
async function withOlderCache(): Promise<Dirs> {
  const dirs = await fixtureDirs(recorded);
  await loadHistory(dirs.logDir, dirs.homeDir);
  const cache = await loadParseCache(dirs.homeDir);
  const old: ParseCache = Object.fromEntries(
    Object.entries(cache).map(([path, entry]) => [path, { ...entry, parsed: { ...entry.parsed, parserVersion: 3, requests: entry.parsed.requests.map(older) } }]),
  );
  await saveParseCache(dirs.homeDir, old);
  return dirs;
}

describe('a parse cache written before rewrite causes', () => {
  it('reads the transcript again', async () => {
    const dirs = await withOlderCache();

    const restarted = await loadHistory(dirs.logDir, dirs.homeDir);

    expect(restarted.filesRead).toBe(1);
  });

  it('works out the cause from the request records after reading it again', async () => {
    const restarted = await loadDirs(await withOlderCache());

    const body = await onlySessionDetail(restarted);

    const found = body.timelines.flatMap((t) => t.requests).find((r) => r.ts === T0 + 65 * SEC)?.rewrite;
    expect({ cause: found?.cause, changed: found?.changed }).toEqual({ cause: 'early prefix change', changed: ['tools'] });
  });

  it('reads the transcript only once', async () => {
    const dirs = await withOlderCache();
    await loadHistory(dirs.logDir, dirs.homeDir);

    const third = await loadHistory(dirs.logDir, dirs.homeDir);

    expect(third.filesRead).toBe(0);
  });
});

describe('no fingerprint or transcript text', () => {
  const parseCacheText = async (loaded: Loaded): Promise<string> => Object.values(await readTree(loaded.homeDir)).join('\n');
  const endpointText = async (loaded: Loaded): Promise<string> => (await loaded.app.request(detailPath(loaded.history.sessions[0]!.id))).text();

  const rows: { what: string; marker: string; place: string; read: (loaded: Loaded) => Promise<string> }[] = [
    { what: 'a fingerprint', marker: FP, place: 'the parse cache', read: parseCacheText },
    { what: 'transcript text', marker: PRIVATE, place: 'the parse cache', read: parseCacheText },
    { what: 'a fingerprint', marker: FP, place: 'GET /api/sessions/:id', read: endpointText },
    { what: 'transcript text', marker: PRIVATE, place: 'GET /api/sessions/:id', read: endpointText },
  ];

  it.each(rows)('keeps $what out of $place', async ({ marker, read }) => {
    const loaded = await loadFixture(recorded);

    expect(await read(loaded)).not.toContain(marker);
  });
});

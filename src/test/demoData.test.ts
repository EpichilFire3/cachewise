import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoFolderError } from '../server/demo';
import { HOUR, readTree, removeTempDirs, tempDir } from './jsonl';
import { LIVE_NOW } from './liveFixtures';
import { closeDemos, entriesOf, stampOf, startDemo, tickerRequests, type Entry } from './demoRig';
import { MIN } from './replayFixtures';

// Ticket #53, spec Behaviour 24, 25 and 27 and Failure 30, observed on the demo folder prepareDemo makes. The
// clock is frozen at LIVE_NOW (Date only, ledger Ruling 4): startup is LIVE_NOW, so the ticker's first request
// is stamped LIVE_NOW and every sample entry falls before it (ledger Ruling 2). The system temporary folder is
// moved with TMPDIR where a test needs to see or break it.

const START = LIVE_NOW;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
});

afterEach(async () => {
  await closeDemos();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await removeTempDirs();
});

const ROOT = fileURLToPath(new URL('../../', import.meta.url)).replace(/[\\/]$/, '');

const keyOf = (entry: Entry): string => `${entry.file}#${entry.line}`;

/** The shipped sample (src/server/demoLogs.json, file path to file text): each file's count of non-empty lines, by path with / separators. */
function sampleLineCounts(): Map<string, number> {
  const shipped = JSON.parse(readFileSync(join(ROOT, 'src', 'server', 'demoLogs.json'), 'utf8')) as Record<string, string>;
  return new Map(
    Object.entries(shipped).map(([file, text]) => [file.split(/[\\/]/).join('/'), text.split('\n').filter((line) => line.trim() !== '').length]),
  );
}

describe('prepareDemo folders', () => {
  it('makes the log and home folders inside the system temporary folder', async () => {
    const tmp = await tempDir();
    vi.stubEnv('TMPDIR', tmp);

    const demo = await startDemo(START);

    expect({
      logInside: demo.logDir.startsWith(tmp + sep),
      homeInside: demo.homeDir.startsWith(tmp + sep),
      separate: demo.logDir !== demo.homeDir,
    }).toEqual({ logInside: true, homeInside: true, separate: true });
  });
});

describe('demo timestamps', () => {
  it('puts the newest sample entry 3 minutes before startup', async () => {
    const demo = await startDemo(START);

    // Sample entries are the shipped sample's own lines: the first N lines of each sample file, N being that file's
    // line count in demoLogs.json. The ticker only appends after them, whatever stamp it gives its lines.
    const sample = sampleLineCounts();
    const stamps = (await entriesOf(demo.logDir))
      .filter((entry) => entry.line < (sample.get(entry.file.split(/[\\/]/).join('/')) ?? 0))
      .map(stampOf)
      .filter((at) => !Number.isNaN(at));

    expect(Math.max(...stamps)).toBe(START - 3 * MIN);
  });

  it('writes the first ticker request to the first ticker session at startup', async () => {
    const demo = await startDemo(START);

    const ticks = await tickerRequests(demo, START);

    expect(ticks).toEqual([{ session: 0, at: START }]);
  });

  // Ledger Ruling 15: the invariant needs two startups; the second starts an hour after the first.
  it('moves every entry by the same amount for startups an hour apart', async () => {
    const first = await entriesOf((await startDemo(START)).logDir);
    vi.setSystemTime(START + HOUR);

    const second = await entriesOf((await startDemo(START + HOUR)).logDir);

    const later = new Map(second.map((entry) => [keyOf(entry), stampOf(entry)]));
    const moves = [...new Set(first.filter((entry) => !Number.isNaN(stampOf(entry))).map((entry) => (later.get(keyOf(entry)) ?? NaN) - stampOf(entry)))];
    expect({ entries: second.map(keyOf).sort(), moves }).toEqual({ entries: first.map(keyOf).sort(), moves: [HOUR] });
  });
});

describe('demo content', () => {
  it('records a working folder on every user and assistant entry', async () => {
    const demo = await startDemo(START);

    const entries = await entriesOf(demo.logDir);

    const without = entries
      .filter((entry) => entry.value['type'] === 'user' || entry.value['type'] === 'assistant')
      .filter((entry) => typeof entry.value['cwd'] !== 'string' || entry.value['cwd'] === '')
      .map(keyOf);
    expect(without).toEqual([]);
  });

  // Ledger Ruling 10.
  it("names neither the home folder of this machine nor this repository's folder", async () => {
    const demo = await startDemo(START);

    const text = Object.values(await readTree(demo.logDir)).join('\n');

    expect([homedir(), ROOT].filter((path) => text.includes(path))).toEqual([]);
  });

  // Ledger Ruling 11: the builders are src/test/jsonl.ts (bundle Externals).
  it("builds the sample with the test suite's log builders", () => {
    const script = readFileSync(join(ROOT, 'src', 'server', 'buildDemoLogs.ts'), 'utf8');

    expect(script).toMatch(/from\s+['"][^'"]*test\/jsonl(\.js|\.ts)?['"]/);
  });
});

describe('demo folder failures', () => {
  const places: { name: string; make: (dir: string) => Promise<string> }[] = [
    { name: 'the temporary folder does not exist', make: (dir) => Promise.resolve(join(dir, 'missing-qx7')) },
    {
      name: 'a file stands where the temporary folder should be',
      make: async (dir) => {
        const path = join(dir, 'file-qx7');
        await writeFile(path, 'not a folder');
        return path;
      },
    },
  ];

  it.each(places)('rejects with a DemoFolderError naming the folder when $name', async ({ make }) => {
    const folder = await make(await tempDir());
    vi.stubEnv('TMPDIR', folder);

    const error = await startDemo(START).then(
      () => null,
      (failure: unknown) => failure,
    );

    expect({ type: error instanceof DemoFolderError, named: error instanceof Error && error.message.includes(folder) }).toEqual({ type: true, named: true });
  });
});

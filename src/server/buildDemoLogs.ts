// Rebuilds demoLogs.json, the made-up log folder `cachewise --demo` copies, from the test suite's log builders, so it can be
// rebuilt when Claude Code's log format changes: `npx tsx src/server/buildDemoLogs.ts`. Nothing here is random: a rebuild
// with the same builders writes the same file. Only the order and spacing of the entries matter, since the demo moves every
// timestamp to the present when it starts.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { encode } from '../core/projects';
import { assistant, compaction, humanPrompt, jsonl, SEC } from '../test/jsonl';
import { withOrigin } from '../test/origins';
import { aiTitle, metaJson, runPaths } from '../test/titles';
import { TICKER_SESSIONS } from './demo';

const MINUTE = 60 * SEC;
const HOUR = 60 * MINUTE;
const END = Date.parse('2026-12-01T12:00:00.000Z');
const SONNET = 'claude-sonnet-5-5';
const OPUS = 'claude-opus-5-5';

interface Run {
  agentType: string;
  description: string;
  /** Which turn it works in and how long after that turn's prompt it starts. */
  turn: number;
  after: number;
  requests: number;
}

interface Spec {
  id: string;
  cwd: string;
  title: string;
  /** How long before the newest entry of the sample the session's last request falls. */
  behind: number;
  window: '5m' | '1h';
  /** The last request stops for a tool, so the session is still working. */
  isWorking?: boolean;
  /** Tokens of the first request's prefix. */
  prefix: number;
  /** The turn that reads files, and how many of its requests each add 10,000 tokens. */
  readsTurn: 0 | 1;
  reads: number;
  /** Minutes away before turns 1, 2, ...; the turn count is one more. */
  gaps: number[];
  /** One prompt for each turn. */
  prompts: string[];
  /** The turn whose second request is the first on OPUS, and the turn that starts with a compaction. */
  opusTurn?: number;
  compactTurn?: number;
  /** The turn whose second request Claude Code records as a tools_changed miss, and the one whose second request loses 40,000 cached tokens unrecorded. */
  toolsTurn?: number;
  dropTurn?: number;
  runs?: Run[];
}

const [TICK_A, TICK_B] = TICKER_SESSIONS;
const idOf = (file: string): string => file.slice(file.lastIndexOf('/') + 1, -'.jsonl'.length);

const SPECS: Spec[] = [
  {
    id: '1a6e3c90-7b52-4f18-9d07-3e5c2b8f6a06',
    cwd: '/home/demo/work/orchard-api',
    title: 'Try a Redis cache for sessions',
    behind: 6 * 24 * HOUR,
    window: '5m',
    prefix: 22_000,
    readsTurn: 1,
    reads: 7,
    gaps: [8, 2, 1, 3, 2, 840, 1, 3, 2, 150, 4, 1],
    toolsTurn: 5,
    prompts: [
      'Try a Redis cache for the session store instead of the database.',
      'Show me where sessions are read and written today.',
      'Add a small cache class with get, set and expire.',
      'Use it in the login handler first.',
      'Make the session lifetime come from the config.',
      'I added the Redis MCP server. Use it to check the session keys.',
      'Back on the Redis cache. Did the keys expire as expected?',
      'Add a test that a session expires on time.',
      'Log a cache miss at debug level.',
      'Handle Redis being down by falling back to the database.',
      'Measure login time with and without the cache.',
      'Write the result into the pull request notes.',
      'Remove the cache flag we no longer need.',
    ],
  },
  {
    id: 'b4f60d83-1e57-42c9-9a08-5c2e8f1a7d05',
    cwd: '/home/demo/notes-cli',
    title: 'Rename the init command',
    behind: 3 * 24 * HOUR,
    window: '5m',
    prefix: 22_000,
    readsTurn: 1,
    reads: 7,
    gaps: [12, 3, 1, 2, 4, 780, 1, 2, 180, 3, 1],
    prompts: [
      'Rename the init command to setup and keep init as an alias.',
      'List every place the old name is mentioned.',
      'Update the help text to say setup.',
      'Print a note when someone runs init.',
      'Add a test for the alias.',
      'Rename it in the README too.',
      'Morning. Did the alias keep its flags?',
      'Fix the flag it dropped.',
      'Run the tests and show me the failures.',
      'Back. Add a changelog line for the rename.',
      'Bump the version to the next minor.',
      'One last look at the help output.',
    ],
  },
  {
    id: '6d29f4b1-0c83-4e7a-a5f6-8b1d47e2c907',
    cwd: '/home/demo/work/app',
    title: 'Upgrade the date library',
    behind: 52 * HOUR,
    window: '5m',
    prefix: 22_000,
    readsTurn: 1,
    reads: 7,
    gaps: [15, 1, 2, 3, 1, 900, 2, 4, 1, 240, 2],
    dropTurn: 4,
    prompts: [
      'Upgrade the date library to the latest major version.',
      'Find every place we call it.',
      'Replace the removed format calls.',
      'Fix the parsing of dates without a time zone.',
      'Run the tests and fix what the upgrade broke.',
      'Check the invoice screen for date errors.',
      'Morning. Does the build pass with the new version?',
      'Remove the old library from the lockfile.',
      'Add a test for the week start.',
      'Update the docs for the date helpers.',
      'Run the whole suite once more.',
      'Sum up what changed in two lines.',
    ],
  },
  {
    id: '5d90b3e2-6c14-4a77-8f3a-2b1e9c7d4a02',
    cwd: '/home/demo/work/orchard-api',
    title: 'Fix the flaky invoice test',
    behind: 26 * HOUR,
    window: '5m',
    prefix: 22_000,
    readsTurn: 0,
    reads: 9,
    gaps: [1, 2, 0.7, 3, 4, 2],
    prompts: [
      'The invoice total test fails one run in five. Find out why.',
      'So it is the clock. Freeze it in the test.',
      'Run it twenty times to be sure.',
      'Check the other tests for the same clock problem.',
      'Fix the two that read the clock.',
      'Run the whole invoice suite.',
      'Good. Write the commit message.',
    ],
  },
  {
    id: '2c8e41f7-93ab-4d06-a5e1-7f0b36d92c03',
    cwd: '/home/demo/oss/app',
    title: 'Move the build over to Vite',
    behind: 3.5 * HOUR,
    window: '5m',
    prefix: 22_000,
    readsTurn: 0,
    reads: 7,
    gaps: [2, 6, 1, 3, 10, 780, 4, 18],
    opusTurn: 6,
    compactTurn: 8,
    prompts: [
      'Replace the webpack config with Vite.',
      'Port the dev server proxy settings.',
      'The aliases in the config do not resolve. Fix them.',
      'Make the production build output match the old folder layout.',
      'The test run fails on the new config. Take a look.',
      'Move the static assets over.',
      'Morning. Pick the env variable bug up where we left it.',
      'Run the build again and show me the size.',
      'Compact what we have and move on to the test runner.',
    ],
  },
  {
    id: idOf(TICK_A.file),
    cwd: TICK_A.cwd,
    title: 'Paginate the orders endpoint',
    behind: 0,
    window: '5m',
    prefix: 20_000,
    readsTurn: 0,
    reads: 6,
    gaps: [2, 7, 1, 12, 3, 3, 9, 45, 2],
    prompts: [
      'The orders list returns everything at once. Add cursor pagination.',
      'Keep the page size at 50 and cap it at 200.',
      'Now the client in the dashboard needs to follow the cursor.',
      'Add tests for the first page, the last page and a bad cursor.',
      'What happens when the cursor points at a deleted order?',
      'Return a clear error for that case.',
      'Document the cursor format in the API notes.',
      'Run the orders tests and show me the failures.',
      'Back from lunch. Where were we with the cursor tests?',
      'Good. Add the missing test for the empty page.',
    ],
    runs: [
      { agentType: 'Explore', description: 'Find every caller of the orders list', turn: 0, after: 20 * SEC, requests: 5 },
      { agentType: 'Explore', description: 'Check the dashboard client for paging code', turn: 2, after: 15 * SEC, requests: 3 },
      { agentType: 'test-runner', description: 'Run the orders tests', turn: 3, after: 10 * SEC, requests: 4 },
    ],
  },
  {
    id: idOf(TICK_B.file),
    cwd: TICK_B.cwd,
    title: 'Add a dark mode switch to settings',
    behind: MINUTE,
    window: '5m',
    prefix: 22_000,
    readsTurn: 0,
    reads: 8,
    gaps: [1, 6, 2, 14, 3],
    prompts: [
      'Add a dark mode switch to the settings page.',
      'Keep the choice after a reload.',
      'The toggle looks too small on a phone. Make the target bigger.',
      'Follow the system setting when nothing is saved.',
      'Check the contrast of the muted text in dark mode.',
      'Show me the diff of the settings page.',
    ],
  },
  {
    id: '9e17c5a0-4d28-4b93-8c6f-1a3d70e5b204',
    cwd: '/home/demo/notes-cli',
    title: 'Draft the 0.3 release notes',
    behind: 3 * MINUTE,
    window: '1h',
    isWorking: true,
    prefix: 22_000,
    readsTurn: 0,
    reads: 13,
    gaps: [8, 20, 18],
    prompts: [
      'Draft the release notes for 0.3 from the merged changes.',
      'Shorter, and put the breaking change first.',
      'Add a line about the new setup command.',
      'Check every link in the notes.',
    ],
  },
];

/** The same spacing every time: 10 to 45 seconds between the requests of a turn. */
const stepOf = (n: number): number => (10 + ((n * 17) % 36)) * SEC;

/** The turn's request count: the reads turn has two more than its file reads, any other three to eight. */
const requestsIn = (spec: Spec, t: number): number => (t === spec.readsTurn ? spec.reads + 2 : 3 + ((t * 5) % 6));

/** The line with the cache miss reason Claude Code records on a response, in the shape the app reads. */
function withMissReason(line: string, type: string): string {
  const entry = JSON.parse(line) as { message: Record<string, unknown> };
  return JSON.stringify({ ...entry, message: { ...entry.message, diagnostics: { cache_miss_reason: { type } } } });
}

interface Built {
  main: string[];
  runs: { file: string; lines: string[]; meta: string }[];
}

/** One session's lines, laid out from time 0 and then moved so its last request falls `behind` before the newest entry. */
function build(spec: Spec): Built {
  const writeKey = spec.window === '5m' ? 'write5m' : 'write1h';
  const windowMs = spec.window === '5m' ? 5 * MINUTE : HOUR;
  const layout: { at: number; make: (at: number) => string }[] = [];
  const starts: number[] = [];
  let at = 0;
  let context = spec.prefix;
  let lastReply: number | null = null;
  let lastModel = SONNET;
  let n = 0;
  for (const [t, prompt] of spec.prompts.entries()) {
    at += t === 0 ? 0 : (spec.gaps[t - 1] ?? 0) * MINUTE;
    starts.push(at);
    if (t === spec.compactTurn) {
      layout.push({ at, make: compaction });
      context = 30_000;
      lastReply = null;
    }
    layout.push({ at, make: (when) => humanPrompt(when, prompt) });
    const count = requestsIn(spec, t);
    for (let r = 0; r < count; r++) {
      at += stepOf(n);
      const isRead = t === spec.readsTurn && r < spec.reads;
      const fresh = isRead ? 10_000 : 600 + ((n * 211) % 2_200);
      const model = spec.opusTurn !== undefined && (t > spec.opusTurn || (t === spec.opusTurn && r >= 1)) ? OPUS : SONNET;
      const isSecond = r === 1;
      // A cache that ran out, or a model that changed, is written again in full; so is a prefix Claude Code says changed.
      const isRewrite = lastReply === null || at - lastReply > windowMs || model !== lastModel || (isSecond && t === spec.toolsTurn);
      const lost = isSecond && t === spec.dropTurn ? 40_000 : 0;
      const usage = isRewrite
        ? { input: 12, [writeKey]: context + fresh, output: 400 }
        : { input: 12, read: context - lost, [writeKey]: lost + fresh, output: 400 };
      const isLast = r === count - 1;
      const stop = isLast && !(spec.isWorking && t === spec.prompts.length - 1) ? 'end_turn' : 'tool_use';
      const id = `msg_${spec.id.slice(0, 8)}_${n}`;
      const isRecorded = isSecond && t === spec.toolsTurn;
      layout.push({
        at,
        make: (when) => {
          const line = assistant({ id, at: when, model, stop, usage });
          return isRecorded ? withMissReason(line, 'tools_changed') : line;
        },
      });
      context += fresh;
      lastReply = at;
      lastModel = model;
      n++;
    }
  }
  const shift = END - spec.behind - at;
  const withCwd = (line: string): string => withOrigin(line, { cwd: spec.cwd });

  const runs = (spec.runs ?? []).map((run, i) => {
    const file = `agent-${spec.id.slice(0, 8)}${i}`;
    const start = (starts[run.turn] ?? 0) + run.after + shift;
    const lines = Array.from({ length: run.requests }, (_, k) => {
      const usage = k === 0 ? { input: 8, [writeKey]: 6_000, output: 200 } : { input: 8, read: 6_000 + k * 700, [writeKey]: 700, output: 200 };
      const stop = k === run.requests - 1 ? 'end_turn' : 'tool_use';
      return withCwd(assistant({ id: `msg_${file}_${k}`, at: start + k * 12 * SEC, model: SONNET, stop, usage }));
    });
    return { file, lines, meta: metaJson({ description: run.description, agentType: run.agentType }) };
  });
  return { main: [aiTitle(spec.title, spec.id), ...layout.map(({ at: when, make }) => withCwd(make(when + shift)))], runs };
}

/** The text of demoLogs.json: the same bytes on every call. */
export function sampleText(): string {
  const tree: Record<string, string> = {};
  for (const spec of SPECS) {
    const built = build(spec);
    const folder = encode(spec.cwd);
    const { session } = runPaths(folder, spec.id, '');
    tree[session] = jsonl(...built.main);
    for (const run of built.runs) {
      const { run: runPath, meta } = runPaths(folder, spec.id, run.file);
      tree[runPath] = jsonl(...run.lines);
      tree[meta] = run.meta;
    }
  }
  return `${JSON.stringify(tree, null, 1)}\n`;
}

// Importing this file (the test suite does, to compare a rebuild with the committed sample) writes nothing.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await writeFile(fileURLToPath(new URL('./demoLogs.json', import.meta.url)), sampleText());
  console.log('demoLogs.json rebuilt');
}

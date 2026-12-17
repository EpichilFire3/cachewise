// Rebuilds demoLogs.json, the made-up log folder `cachewise --demo` copies, from the test suite's log builders, so it can be
// rebuilt when Claude Code's log format changes: `npx tsx src/server/buildDemoLogs.ts`. Nothing here is random: a rebuild
// with the same builders writes the same file. Only the order and spacing of the entries matter, since the demo moves every
// timestamp to the present when it starts.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { assistant, compaction, humanPrompt, jsonl, SEC } from '../test/jsonl';
import { withOrigin } from '../test/origins';
import { aiTitle, metaJson } from '../test/titles';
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

interface Turn {
  /** Time since the last reply of the turn before. */
  away: number;
  prompt: string;
  requests: number;
  model?: string;
  compactsFirst?: boolean;
}

interface Spec {
  id: string;
  folder: string;
  cwd: string;
  title: string;
  /** When the session's last request falls. */
  endsAt: number;
  window: '5m' | '1h';
  /** The last request stops for the user unless this is set to a stop that keeps the agent working. */
  lastStop?: string;
  turns: Turn[];
  runs?: Run[];
}

const encode = (cwd: string): string => cwd.replace(/[^a-zA-Z0-9]/g, '-');
const [TICK_A, TICK_B] = TICKER_SESSIONS;
const idOf = (file: string): string => file.slice(file.lastIndexOf('/') + 1, -'.jsonl'.length);

const SPECS: Spec[] = [
  {
    id: idOf(TICK_A.file),
    folder: encode(TICK_A.cwd),
    cwd: TICK_A.cwd,
    title: 'Paginate the orders endpoint',
    endsAt: END,
    window: '5m',
    turns: [
      { away: 0, prompt: 'The orders list returns everything at once. Add cursor pagination.', requests: 9 },
      { away: 40 * SEC, prompt: 'Keep the page size at 50 and cap it at 200.', requests: 6 },
      { away: 7 * MINUTE, prompt: 'Now the client in the dashboard needs to follow the cursor.', requests: 11 },
      { away: 2 * MINUTE, prompt: 'Add tests for the first page, the last page and a bad cursor.', requests: 8 },
    ],
    runs: [
      { agentType: 'Explore', description: 'Find every caller of the orders list', turn: 0, after: 20 * SEC, requests: 5 },
      { agentType: 'test-runner', description: 'Run the orders tests', turn: 3, after: 10 * SEC, requests: 4 },
      { agentType: 'Explore', description: 'Check the dashboard client for paging code', turn: 2, after: 15 * SEC, requests: 3 },
    ],
  },
  {
    id: '5d90b3e2-6c14-4a77-8f3a-2b1e9c7d4a02',
    folder: encode(TICK_A.cwd),
    cwd: TICK_A.cwd,
    title: 'Fix the flaky invoice test',
    endsAt: END - 26 * HOUR,
    window: '5m',
    turns: [
      { away: 0, prompt: 'The invoice total test fails one run in five. Find out why.', requests: 12 },
      { away: 25 * MINUTE, prompt: 'So it is the clock. Freeze it in the test.', requests: 7 },
      { away: 3 * HOUR, prompt: 'Run the whole suite ten times to be sure.', requests: 5 },
    ],
    runs: [
      { agentType: 'general-purpose', description: 'Run the invoice test twenty times', turn: 0, after: 2 * MINUTE, requests: 6 },
      { agentType: 'Explore', description: 'List the tests that read the clock', turn: 1, after: 30 * SEC, requests: 4 },
    ],
  },
  {
    id: idOf(TICK_B.file),
    folder: encode(TICK_B.cwd),
    cwd: TICK_B.cwd,
    title: 'Add a dark mode switch to settings',
    endsAt: END - MINUTE,
    window: '5m',
    turns: [
      { away: 0, prompt: 'Add a dark mode switch to the settings page.', requests: 8 },
      { away: 90 * SEC, prompt: 'Keep the choice after a reload.', requests: 6 },
      { away: 5 * MINUTE, prompt: 'The toggle looks too small on a phone. Make the target bigger.', requests: 7 },
    ],
  },
  {
    id: '2c8e41f7-93ab-4d06-a5e1-7f0b36d92c03',
    folder: encode('/home/demo/oss/app'),
    cwd: '/home/demo/oss/app',
    title: 'Move the build over to Vite',
    endsAt: END - 7 * HOUR,
    window: '5m',
    turns: [
      { away: 0, prompt: 'Replace the webpack config with Vite.', requests: 14 },
      { away: 12 * MINUTE, prompt: 'The environment variables are not picked up any more.', requests: 9, model: OPUS },
      { away: 50 * MINUTE, prompt: 'Compact what we have and move on to the test runner.', requests: 10, compactsFirst: true },
    ],
    runs: [{ agentType: 'Explore', description: 'List the webpack plugins in use', turn: 0, after: 20 * SEC, requests: 4 }],
  },
  {
    id: '9e17c5a0-4d28-4b93-8c6f-1a3d70e5b204',
    folder: encode('/home/demo/notes-cli'),
    cwd: '/home/demo/notes-cli',
    title: 'Draft the 0.3 release notes',
    endsAt: END - 40 * MINUTE,
    window: '1h',
    lastStop: 'tool_use',
    turns: [
      { away: 0, prompt: 'Draft the release notes for 0.3 from the merged changes.', requests: 10 },
      { away: 20 * MINUTE, prompt: 'Shorter, and put the breaking change first.', requests: 7 },
    ],
  },
  {
    id: 'b4f60d83-1e57-42c9-9a08-5c2e8f1a7d05',
    folder: encode('/home/demo/notes-cli'),
    cwd: '/home/demo/notes-cli',
    title: 'Rename the init command',
    endsAt: END - 3 * 24 * HOUR,
    window: '5m',
    turns: [{ away: 0, prompt: 'Rename the init command to setup and keep init as an alias.', requests: 9 }],
  },
];

/** The same spacing every time: 10 to 45 seconds between the requests of a turn. */
const stepOf = (n: number): number => (10 + ((n * 17) % 36)) * SEC;

interface Built {
  main: string[];
  runs: { file: string; lines: string[]; meta: string }[];
}

/** One session's lines, laid out from time 0 and then moved so its last request falls at `endsAt`. */
function build(spec: Spec): Built {
  const writeKey = spec.window === '5m' ? 'write5m' : 'write1h';
  const windowMs = spec.window === '5m' ? 5 * MINUTE : HOUR;
  const layout: { at: number; make: (at: number) => string }[] = [];
  const starts: number[] = [];
  let at = 0;
  let context = 16_000;
  let lastReply: number | null = null;
  let lastModel = SONNET;
  let n = 0;
  for (const [t, turn] of spec.turns.entries()) {
    at += turn.away;
    starts.push(at);
    if (turn.compactsFirst) {
      layout.push({ at, make: compaction });
      context = 9_000;
      lastReply = null;
    }
    layout.push({ at, make: (when) => humanPrompt(when, turn.prompt) });
    const model = turn.model ?? lastModel;
    for (let r = 0; r < turn.requests; r++) {
      at += stepOf(n);
      const fresh = 600 + ((n * 211) % 2_200);
      // A cache that ran out, or a model that changed, is written again in full.
      const isRewrite = lastReply === null || at - lastReply > windowMs || model !== lastModel;
      const usage = isRewrite ? { input: 12, [writeKey]: context + fresh, output: 400 } : { input: 12, read: context, [writeKey]: fresh, output: 400 };
      const isLastOfTurn = r === turn.requests - 1;
      const stop = isLastOfTurn ? (t === spec.turns.length - 1 ? (spec.lastStop ?? 'end_turn') : 'end_turn') : 'tool_use';
      const id = `msg_${spec.id.slice(0, 8)}_${n}`;
      layout.push({ at, make: (when) => assistant({ id, at: when, model, stop, usage }) });
      context += fresh;
      lastReply = at;
      lastModel = model;
      n++;
    }
  }
  const shift = spec.endsAt - at;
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

async function main(): Promise<void> {
  const tree: Record<string, string> = {};
  for (const spec of SPECS) {
    const built = build(spec);
    tree[`${spec.folder}/${spec.id}.jsonl`] = jsonl(...built.main);
    for (const run of built.runs) {
      tree[`${spec.folder}/${spec.id}/subagents/${run.file}.jsonl`] = jsonl(...run.lines);
      tree[`${spec.folder}/${spec.id}/subagents/${run.file}.meta.json`] = run.meta;
    }
  }
  await writeFile(fileURLToPath(new URL('./demoLogs.json', import.meta.url)), `${JSON.stringify(tree, null, 1)}\n`);
  console.log(`demoLogs.json: ${Object.keys(tree).length} files`);
}

await main();

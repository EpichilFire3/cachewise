import { spawn, type ChildProcess } from 'node:child_process';
import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { LiveResponse } from '../server/liveRoutes';
import { assistant, fixtureDirs, jsonl, readTree, removeTempDirs, T0, tempDir, type Dirs, type Files } from './jsonl';
import { deadline, freePort } from './liveFixtures';
import { putStandIn } from './planUsageStandIn';

// Ticket #53, spec Behaviour 24 and 26 and Failure 30, observed on the cachewise command itself, built as
// builtCommand.test.ts builds it: into a temporary package folder laid out as an install is, then run with node
// from another working directory. CACHEWISE_LOG_DIR and CACHEWISE_HOME point at folders of the test's own,
// holding a private session and a settings file, HOME is a temporary folder, and TMPDIR is a fresh temporary
// folder, so the demo's own folders are seen to be made inside it. Processes and sockets are read from Linux
// /proc (ledger Ruling 9). Every started process is stopped after its test. Nothing reaches beyond 127.0.0.1.

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

interface Manifest {
  scripts: Record<string, string | undefined>;
}

const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as Manifest;

/** Bounds on the build and on one run of the command, so a hang fails the test instead of holding the suite. */
const BUILD_MS = 180_000;
const RUN_MS = 30_000;
const PRINT_MS = 20_000;

/** The script's output folder, which the build here points at the temporary package folder instead. */
const OUT_DIR = /--outDir\s+dist\/server(?=\s|$)/;

/** The environment of the runner, without the test runner's own variables and without any cachewise setting. */
function inheritedEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) => key !== 'NODE_ENV' && !key.startsWith('VITEST') && !key.startsWith('CACHEWISE_')),
  );
}

interface Finished {
  code: number | null;
  output: string;
}

/** Runs a command to its end, stdout and stderr together. */
function runToEnd(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): Promise<Finished> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString('utf8')));
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, output }));
  });
}

let packageRoot = '';
let mainJs = '';

beforeAll(async () => {
  packageRoot = await mkdtemp(join(tmpdir(), 'cachewise-built-'));
  const outDir = join(packageRoot, 'dist', 'server');
  const script = manifest.scripts['build:server'];
  if (script === undefined || !OUT_DIR.test(script)) throw new Error(`build:server does not build into dist/server: ${String(script)}`);
  const env = { ...inheritedEnv(), PATH: `${join(ROOT, 'node_modules', '.bin')}${delimiter}${process.env.PATH ?? ''}` };
  const built = await runToEnd('sh', ['-c', script.replace(OUT_DIR, `--outDir '${outDir}'`)], ROOT, env);
  if (built.code !== 0) throw new Error(`build:server exited ${String(built.code)}: ${built.output}`);
  await mkdir(join(packageRoot, 'dist', 'ui'), { recursive: true });
  await writeFile(join(packageRoot, 'dist', 'ui', 'index.html'), '<!doctype html><title>cachewise</title>');
  await copyFile(join(ROOT, 'package.json'), join(packageRoot, 'package.json'));
  await symlink(join(ROOT, 'node_modules'), join(packageRoot, 'node_modules'), 'dir');
  mainJs = join(outDir, 'main.js');
}, BUILD_MS);

afterAll(async () => {
  if (packageRoot !== '') await rm(packageRoot, { recursive: true, force: true });
});

interface Started {
  pid: number;
  /** Resolves with the output once it satisfies pred; rejects if the command ends first. */
  until: (pred: (output: string) => boolean) => Promise<string>;
  finished: Promise<Finished>;
}

const running = new Map<ChildProcess, Promise<Finished>>();

afterEach(async () => {
  await Promise.all(
    [...running.entries()].map(async ([child, finished]) => {
      child.kill('SIGKILL');
      await finished;
    }),
  );
  running.clear();
  vi.unstubAllEnvs();
  await removeTempDirs();
});

/** Markers only the test's own log folder carries. */
const PRIVATE_MARKERS = ['proj-private-qx7', 'sess-private-qx7'];

const PRIVATE_LOGS: Files = { 'proj-private-qx7/sess-private-qx7.jsonl': jsonl(assistant({ id: 'msg_private_qx7', at: T0 })) };

/** A settings file whose M of 3 differs from the default 10 (foreignRequests.test.ts). */
const SAVED_SETTINGS = JSON.stringify({ hookRoute: false, notifyOn: false, notifyBeforeMinutes: 3, notifyChannel: 'browser', notifyOnSince: T0 });

/** The folders one run uses: the CACHEWISE folders, the user's home, a working directory away from the package, and TMPDIR. */
interface Place extends Dirs {
  userHome: string;
  cwd: string;
  tmp: string;
}

async function place(): Promise<Place> {
  const dirs = await fixtureDirs(PRIVATE_LOGS);
  await writeFile(join(dirs.homeDir, 'settings.json'), SAVED_SETTINGS);
  return { ...dirs, userHome: await tempDir(), cwd: await tempDir(), tmp: await tempDir() };
}

function commandEnv(at: Place, vars: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...inheritedEnv(),
    HOME: at.userHome,
    USERPROFILE: at.userHome,
    TMPDIR: at.tmp,
    CACHEWISE_LOG_DIR: at.logDir,
    CACHEWISE_HOME: at.homeDir,
    ...vars,
  };
}

/** Starts the built command with node, as the installed bin runs it. */
function startCommand(args: string[], at: Place, vars: Record<string, string> = {}): Started {
  const child = spawn(process.execPath, [mainJs, ...args], { cwd: at.cwd, env: commandEnv(at, vars), stdio: ['ignore', 'pipe', 'pipe'] });
  const state = { output: '' };
  const listeners = new Set<() => void>();
  const onData = (chunk: Buffer): void => {
    state.output += chunk.toString('utf8');
    listeners.forEach((listener) => listener());
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  const finished = new Promise<Finished>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => {
      running.delete(child);
      resolve({ code, output: state.output });
    });
  });
  running.set(child, finished);

  function until(pred: (output: string) => boolean): Promise<string> {
    return new Promise((resolve, reject) => {
      const check = (): void => {
        if (!pred(state.output)) return;
        listeners.delete(check);
        resolve(state.output);
      };
      listeners.add(check);
      check();
      finished.then(({ code, output }) => {
        if (!pred(output)) reject(new Error(`the command exited ${String(code)} before printing it: ${output}`));
      }, reject);
    });
  }

  return { pid: child.pid ?? 0, until, finished };
}

async function runCommand(args: string[], at: Place, vars: Record<string, string> = {}): Promise<Finished> {
  return deadline(PRINT_MS, startCommand(args, at, vars).finished, `cachewise ${args.join(' ')}`);
}

interface Demo {
  at: Place;
  pid: number;
  url: string;
}

/** `cachewise --demo --port <free port>`, once it prints its address. */
async function startDemo(at: Place): Promise<Demo> {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const started = startCommand(['--demo', '--port', String(port)], at);
  await deadline(PRINT_MS, started.until((text) => text.includes(url)), 'the demo start lines');
  return { at, pid: started.pid, url };
}

async function getLive(demo: Demo): Promise<LiveResponse> {
  const response = await fetch(`${demo.url}/api/live`);
  return (await response.json()) as LiveResponse;
}

async function pressPlanUsage(demo: Demo): Promise<void> {
  const response = await fetch(`${demo.url}/api/live/plan-usage`, { method: 'POST' });
  await response.arrayBuffer();
}

function codeOf(error: unknown): unknown {
  return error instanceof Error && 'code' in error ? error.code : undefined;
}

/** The file's text, or null when it, or the process it belongs to, is gone. */
function readIfThere(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (codeOf(error) === 'ENOENT' || codeOf(error) === 'ESRCH') return null;
    throw error;
  }
}

/** The pids whose parent is `pid`, from /proc/<pid>/stat (the field after the command name and state). */
function childrenOf(pid: number): number[] {
  return readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .flatMap((name) => {
      const stat = readIfThere(`/proc/${name}/stat`);
      if (stat === null) return [];
      const parent = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
      return parent === pid ? [Number(name)] : [];
    });
}

/** The inodes of the sockets the process holds open. */
function socketInodes(pid: number): Set<string> {
  const links = readdirSync(`/proc/${pid}/fd`).flatMap((fd) => {
    try {
      return [readlinkSync(`/proc/${pid}/fd/${fd}`)];
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return [];
      throw error;
    }
  });
  return new Set(links.flatMap((link) => /^socket:\[(\d+)\]$/.exec(link)?.[1] ?? []));
}

/** Remote addresses that are none (a listener) or 127.0.0.1, as /proc/net writes them: IPv4, and IPv6 ::, ::1 and ::ffff:127.0.0.1. */
const LOCAL_ONLY = new Set([
  '00000000',
  '0100007F',
  '00000000000000000000000000000000',
  '00000000000000000000000001000000',
  '0000000000000000FFFF00000100007F',
]);

/** The remote addresses of the process's TCP and UDP sockets that are neither none nor 127.0.0.1. */
function foreignAddresses(pid: number): string[] {
  const inodes = socketInodes(pid);
  return ['tcp', 'tcp6', 'udp', 'udp6'].flatMap((kind) => {
    const table = readIfThere(`/proc/${pid}/net/${kind}`);
    if (table === null) return [];
    return table
      .split('\n')
      .slice(1)
      .map((line) => line.trim().split(/\s+/))
      .filter((fields) => fields.length > 9 && inodes.has(fields[9] ?? ''))
      .map((fields) => (fields[2] ?? '').split(':')[0]?.toUpperCase() ?? '')
      .filter((address) => !LOCAL_ONLY.has(address))
      .map((address) => `${kind} ${address}`);
  });
}

describe('cachewise --demo help', () => {
  it(
    'lists --demo in the help text and exits 0',
    async () => {
      const run = await runCommand(['--help'], await place());

      expect({ code: run.code, demo: run.output.includes('--demo') }).toEqual({ code: 0, demo: true });
    },
    RUN_MS,
  );
});

describe('cachewise --demo serving', () => {
  it(
    'serves the demo data on the --port port',
    async () => {
      const demo = await startDemo(await place());

      const response = await fetch(`${demo.url}/api/live`);

      expect({ status: response.status, demo: ((await response.json()) as LiveResponse).demo }).toEqual({ status: 200, demo: true });
    },
    RUN_MS,
  );

  it(
    'serves none of the sessions in CACHEWISE_LOG_DIR',
    async () => {
      const demo = await startDemo(await place());

      const text = await (await fetch(`${demo.url}/api/sessions`)).text();

      expect(PRIVATE_MARKERS.filter((marker) => text.includes(marker))).toEqual([]);
    },
    RUN_MS,
  );

  it(
    'reads no settings from CACHEWISE_HOME',
    async () => {
      const demo = await startDemo(await place());

      const live = await getLive(demo);

      expect(live.settings.notifyBeforeMinutes).toBe(10);
    },
    RUN_MS,
  );

  it(
    'reads its log folder from a new folder inside TMPDIR',
    async () => {
      const at = await place();
      const demo = await startDemo(at);

      const live = await getLive(demo);

      expect(live.logDir.startsWith(at.tmp + sep)).toBe(true);
    },
    RUN_MS,
  );

  it(
    "leaves the CACHEWISE folders, the user's home and the working directory unchanged",
    async () => {
      const at = await place();
      const before = await Promise.all([readTree(at.logDir), readTree(at.homeDir), readTree(at.userHome), readTree(at.cwd)]);
      const demo = await startDemo(at);
      await getLive(demo);
      const put = await fetch(`${demo.url}/api/live/settings`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ hookRoute: true, notifyOn: true, notifyBeforeMinutes: 4 }),
      });
      await put.arrayBuffer();
      const hook = await fetch(`${demo.url}/api/hook`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"session_id":"no-such-session","hook_event_name":"Stop"}' });
      await hook.arrayBuffer();

      const after = await Promise.all([readTree(at.logDir), readTree(at.homeDir), readTree(at.userHome), readTree(at.cwd)]);

      expect(after).toEqual(before);
    },
    RUN_MS,
  );
});

describe('cachewise --demo processes and connections', () => {
  it(
    'has no child process after startup and a plan usage press',
    async () => {
      await putStandIn('answers');
      const demo = await startDemo(await place());
      await getLive(demo);
      await pressPlanUsage(demo);

      const children = childrenOf(demo.pid);

      expect(children).toEqual([]);
    },
    RUN_MS,
  );

  // Ticket #53 "While the demo runs, no child process exists"; spec Behaviour 26 "no process is started". Settings asks
  // GET /api/live/windows each time it opens, and on real logs that route starts Windows PowerShell.
  it(
    'has no child process after GET /api/live/windows',
    async () => {
      const demo = await startDemo(await place());
      const response = await fetch(`${demo.url}/api/live/windows`);
      await response.arrayBuffer();

      const children = childrenOf(demo.pid);

      expect({ status: response.status, children }).toEqual({ status: 200, children: [] });
    },
    RUN_MS,
  );

  it(
    'holds no socket to an address other than 127.0.0.1',
    async () => {
      await putStandIn('answers');
      const demo = await startDemo(await place());
      await getLive(demo);
      await pressPlanUsage(demo);

      const foreign = foreignAddresses(demo.pid);

      expect(foreign).toEqual([]);
    },
    RUN_MS,
  );
});

describe('cachewise --demo failing', () => {
  // Failure 30, ledger Ruling 7: the temp folder cannot be created because TMPDIR names a folder that does not exist.
  it(
    'exits non-zero naming the temp folder it cannot create',
    async () => {
      const at = await place();
      const missing = join(at.tmp, 'missing-qx7');

      const run = await runCommand(['--demo', '--port', String(await freePort())], at, { TMPDIR: missing });

      expect({ failed: run.code !== 0 && run.code !== null, named: run.output.includes(missing) }).toEqual({ failed: true, named: true });
    },
    RUN_MS,
  );
});

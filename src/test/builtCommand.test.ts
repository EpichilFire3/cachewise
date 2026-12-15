import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { fixtureDirs, removeTempDirs, tempDir, type Dirs } from './jsonl';
import { deadline } from './liveFixtures';

// Ticket #41, spec Behaviour 2, Behaviour 3 and Failure 31, observed on the cachewise command itself. The command
// is built once with the package's own build:server script into a temporary package folder laid out as an
// install is (package.json, dist/server/main.js, dist/ui, and node_modules for the runtime dependencies),
// then run with node from another working directory. The log and home folders, and HOME, are temporary
// folders; every started process is stopped after its test. Nothing reaches beyond 127.0.0.1.

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

interface Manifest {
  version: string;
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
  /** Resolves with the output once it satisfies pred; rejects if the command ends first. */
  until: (pred: (output: string) => boolean) => Promise<string>;
  finished: Promise<Finished>;
}

const running = new Map<ChildProcess, Promise<Finished>>();
const held: Server[] = [];

afterEach(async () => {
  await Promise.all(
    [...running.entries()].map(async ([child, finished]) => {
      child.kill('SIGKILL');
      await finished;
    }),
  );
  running.clear();
  await Promise.all(held.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
  await removeTempDirs();
});

/** The folders one run uses: the cachewise log and home folders, the user's home, and a working directory away from the package. */
interface Place extends Dirs {
  userHome: string;
  cwd: string;
}

async function place(): Promise<Place> {
  return { ...(await fixtureDirs({})), userHome: await tempDir(), cwd: await tempDir() };
}

function commandEnv(at: Place, vars: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    ...inheritedEnv(),
    HOME: at.userHome,
    USERPROFILE: at.userHome,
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

  return { until, finished };
}

async function runCommand(args: string[], at: Place, vars: Record<string, string> = {}): Promise<Finished> {
  return deadline(PRINT_MS, startCommand(args, at, vars).finished, `cachewise ${args.join(' ')}`);
}

function listenOn(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') reject(new Error('no port'));
      else resolve(address.port);
    });
  });
}

/** A port on 127.0.0.1 that was free a moment ago. */
async function freePort(): Promise<number> {
  const server = createServer();
  const port = await listenOn(server, 0);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

/** A port on 127.0.0.1 held by a test server until the test ends. */
async function heldPort(): Promise<number> {
  const server = createServer();
  held.push(server);
  return listenOn(server, 0);
}

describe('cachewise --version and --help', () => {
  it(
    'prints the package version and exits 0 for --version',
    async () => {
      const run = await runCommand(['--version'], await place());

      expect({ code: run.code, version: run.output.includes(manifest.version) }).toEqual({ code: 0, version: true });
    },
    RUN_MS,
  );

  it(
    'prints the options and the three environment variables and exits 0 for --help',
    async () => {
      const run = await runCommand(['--help'], await place());

      const names = ['--port', '--help', '--version', 'CACHEWISE_PORT', 'CACHEWISE_LOG_DIR', 'CACHEWISE_HOME'];
      expect({ code: run.code, named: names.filter((name) => !run.output.includes(name)) }).toEqual({ code: 0, named: [] });
    },
    RUN_MS,
  );
});

describe('cachewise refusing its arguments', () => {
  const faults: { name: string; args: string[]; value: string }[] = [
    { name: 'an unknown option', args: ['--no-such-option-qx7'], value: '--no-such-option-qx7' },
    { name: 'a --port value over 65535', args: ['--port', '65536'], value: '65536' },
    { name: 'a --port value that is not an integer', args: ['--port', '1.5'], value: '1.5' },
    { name: 'a --port value that is not a number', args: ['--port', 'abc'], value: 'abc' },
  ];

  it.each(faults)(
    'names the value, prints the help text and exits 1 for $name',
    async ({ args, value }) => {
      const at = await place();
      const help = (await runCommand(['--help'], at)).output.trim();

      const run = await runCommand(args, at);

      expect({ code: run.code, value: run.output.includes(value), help: help !== '' && run.output.includes(help) }).toEqual({
        code: 1,
        value: true,
        help: true,
      });
    },
    RUN_MS,
  );
});

describe('cachewise starting the server', () => {
  it(
    'serves on the --port port over CACHEWISE_PORT and prints the URL, the log folder and the home folder',
    async () => {
      const at = await place();
      const argPort = await freePort();
      let envPort = await freePort();
      while (envPort === argPort) envPort = await freePort();
      const url = `http://127.0.0.1:${argPort}`;

      const started = startCommand(['--port', String(argPort)], at, { CACHEWISE_PORT: String(envPort) });
      const output = await deadline(
        PRINT_MS,
        started.until((text) => text.includes(url) && text.includes(at.logDir) && text.includes(at.homeDir)),
        'the start lines',
      );
      const response = await fetch(`${url}/api/settings`);
      await response.arrayBuffer();

      expect({
        url: output.includes(url),
        logDir: output.includes(at.logDir),
        homeDir: output.includes(at.homeDir),
        envPort: output.includes(`127.0.0.1:${envPort}`),
        status: response.status,
      }).toEqual({ url: true, logDir: true, homeDir: true, envPort: false, status: 200 });
    },
    RUN_MS,
  );

  it(
    'exits 1 naming the port, --port and CACHEWISE_PORT when the port is already in use',
    async () => {
      const at = await place();
      const port = await heldPort();

      const run = await runCommand(['--port', String(port)], at);

      expect({
        code: run.code,
        port: run.output.includes(String(port)),
        option: run.output.includes('--port'),
        variable: run.output.includes('CACHEWISE_PORT'),
      }).toEqual({ code: 1, port: true, option: true, variable: true });
    },
    RUN_MS,
  );
});

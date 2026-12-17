import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { parsePlanUsage, type PlanUsage } from '../core/planUsage';

const LIMIT_MS = 20_000;

/** Fixed text: nothing from a request reaches the command line (Behaviour 40). */
const USAGE_ARGS = ['-p', '--no-session-persistence', '/usage'];

const NOT_FOUND = "Claude Code's `claude` command is not on the PATH cachewise runs with";
const TOO_SLOW = 'plan usage did not answer within 20 s';

// On Windows an npm install puts a claude.cmd shim on the PATH beside, or instead of, the native claude.exe.
const NAMES = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];

async function isRunnable(file: string): Promise<boolean> {
  try {
    await access(file, constants.X_OK);
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** The first `claude` file on the PATH cachewise runs with, a name at a time so that claude.exe wins over a claude.cmd. */
async function findClaude(): Promise<string | undefined> {
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  for (const name of NAMES) {
    for (const dir of dirs) {
      const file = join(dir, name);
      if (await isRunnable(file)) return file;
    }
  }
  return undefined;
}

interface Run {
  code: number;
  stdout: string;
  /** Settles when the process and everything holding its output are gone, which can be after the run's answer when it was stopped. */
  closed: Promise<void>;
}

/** What a run left; a process that could not start or was stopped leaves a failed one, and the caller reads the signal for why. */
function run(claude: string, args: string[], signal: AbortSignal): Promise<Run> {
  // Node will not start a .cmd without a shell. cmd.exe gets the absolute path found above, since it looks in the working folder first
  // and that is the temporary folder; the arguments are the fixed ones.
  const shim = claude.toLowerCase().endsWith('.cmd');
  const options = { cwd: tmpdir(), signal, stdio: ['ignore', 'pipe', 'ignore'] as ['ignore', 'pipe', 'ignore'], windowsHide: true };
  const child = shim
    ? spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `""${claude}" ${args.join(' ')}"`], { ...options, windowsVerbatimArguments: true })
    : spawn(claude, args, options);
  // The output pipe is held by the grandchild too, so on the claude.cmd path 'close' comes only once the node process behind cmd.exe has ended.
  const closed = new Promise<void>((done) => child.once('close', () => done()));
  return new Promise((resolve) => {
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.once('error', () => resolve({ code: 1, stdout: '', closed }));
    child.once('close', (code) => resolve({ code: code ?? 1, stdout, closed }));
  });
}

/** What Check plan usage answers in the demo: made-up figures, and nothing is run (spec Behaviour 26). */
export const demoPlanUsage = async (): Promise<PlanUsage> => ({
  ok: true,
  at: Date.now(),
  lines: [
    { label: 'session', percent: 42, reset: '5pm' },
    { label: 'all models', percent: 18, reset: 'Fri 9am' },
  ],
});

const fail = (message: string): PlanUsage => ({ ok: false, at: Date.now(), message });

async function readPlanUsage(stopped: (closed: Promise<void>) => void): Promise<PlanUsage> {
  const signal = AbortSignal.timeout(LIMIT_MS);
  const claude = await findClaude();
  if (!claude) return fail(NOT_FOUND);

  const usage = await run(claude, USAGE_ARGS, signal);
  const lines = usage.code === 0 ? parsePlanUsage(usage.stdout) : null;
  if (lines) return { ok: true, at: Date.now(), lines };
  if (signal.aborted) {
    stopped(usage.closed);
    return fail(TOO_SLOW);
  }

  // The version is asked for in what is left of the same 20 s; an answer that does not come in time is an unknown version.
  const version = await run(claude, ['--version'], signal);
  if (signal.aborted) stopped(version.closed);
  const number = version.code === 0 ? /\d+(?:\.\d+)+/.exec(version.stdout)?.[0] : undefined;
  return fail(`could not read plan usage on Claude Code ${number ?? 'an unknown version'}`);
}

/**
 * One run at a time: a press while one is going gets that run's answer.
 * Stopping the run at the limit ends the process Node started; on the claude.cmd path that is cmd.exe, and the node process the npm shim
 * started behind it is not reachable without starting a third kind of process, which the spec rules out. So the run is not over until its
 * output pipe closes: a press before then is answered at once with the limit's text and starts nothing.
 */
export function createPlanUsage(): () => Promise<PlanUsage> {
  let running: Promise<PlanUsage> | undefined;
  let leftRunning = false;
  const stopped = (closed: Promise<void>): void => {
    leftRunning = true;
    void closed.then(() => (leftRunning = false));
  };
  return () => {
    if (leftRunning) return Promise.resolve(fail(TOO_SLOW));
    return (running ??= readPlanUsage(stopped).finally(() => (running = undefined)));
  };
}

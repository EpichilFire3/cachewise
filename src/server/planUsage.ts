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

/** What a run left; a process that could not start or was stopped leaves a failed one, and the caller reads the signal for why. */
async function run(claude: string, args: string[], signal: AbortSignal): Promise<{ code: number; stdout: string }> {
  // Node will not start a .cmd without a shell. cmd.exe gets the absolute path found above, since it looks in the working folder first
  // and that is the temporary folder; the arguments are the fixed ones.
  const shim = claude.toLowerCase().endsWith('.cmd');
  const options = { cwd: tmpdir(), signal, stdio: ['ignore', 'pipe', 'ignore'] as ['ignore', 'pipe', 'ignore'], windowsHide: true };
  const child = shim
    ? spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `""${claude}" ${args.join(' ')}"`], { ...options, windowsVerbatimArguments: true })
    : spawn(claude, args, options);
  return new Promise((resolve) => {
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.once('error', () => resolve({ code: 1, stdout: '' }));
    child.once('close', (code) => resolve({ code: code ?? 1, stdout }));
  });
}

async function readPlanUsage(): Promise<PlanUsage> {
  const signal = AbortSignal.timeout(LIMIT_MS);
  const fail = (message: string): PlanUsage => ({ ok: false, at: Date.now(), message });
  const claude = await findClaude();
  if (!claude) return fail(NOT_FOUND);

  const usage = await run(claude, USAGE_ARGS, signal);
  const lines = usage.code === 0 ? parsePlanUsage(usage.stdout) : null;
  if (lines) return { ok: true, at: Date.now(), lines };
  if (signal.aborted) return fail(TOO_SLOW);

  const version = await run(claude, ['--version'], signal);
  if (signal.aborted) return fail(TOO_SLOW);
  const number = version.code === 0 ? /\d+(?:\.\d+)+/.exec(version.stdout)?.[0] : undefined;
  return fail(`could not read plan usage on Claude Code ${number ?? 'an unknown version'}`);
}

/** One run at a time: a press while one is going gets that run's answer. */
export function createPlanUsage(): () => Promise<PlanUsage> {
  let running: Promise<PlanUsage> | undefined;
  return () => (running ??= readPlanUsage().finally(() => (running = undefined)));
}

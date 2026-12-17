import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { vi } from 'vitest';
import { tempDir } from './jsonl';

// The stand-in `claude` of ticket #46, the external boundary the bundle declares: an executable shell
// script written into a temporary folder that is put first on PATH (vi.stubEnv; each test file restores
// it with vi.unstubAllEnvs). It records every start (its pid, its parent's pid, its working folder and
// its arguments) in a log beside it, answers --version with 2.1.348 (ledger Ruling 15), and answers
// the usage run as the test's kind says. The suite stays POSIX.

/** Captured output of `claude -p --no-session-persistence /usage` on Claude Code 2.1.348 (the spec's fixture). */
export const CAPTURE = [
  'You are currently using your subscription to power your Claude Code usage',
  '',
  'Current session: 11% used · 1h 5m of 5h · resets Dec 16, 7:30pm (Asia/Kolkata)',
  'Current week (all models): 36% used · day 5 of 7 · resets Dec 18, 7:30pm (Asia/Kolkata)',
  'Current week (Fable): 0% used · resets Dec 18, 7:30pm (Asia/Kolkata)',
  '',
  "What's contributing to your usage?",
  'Approximate · sessions on this machine only · shares overlap',
  '',
  'Last 24h · 3188 requests · 7 sessions',
  '  39%  Start fresh when you switch tasks · run /clear',
  '  15%  Check which model "implement" subagents use',
  '  Top skills: /ship 4%, /one-shot 2%, /manage-tickets 1%, /brainstorm 1%, /diagnose 1%, /implement 1%, /minidiff 1%',
  '  Top subagents: implement 15%, one-shot 12%, ticket-orchestrator 11%, test-author 8%, ship-reviewer 6%, debugger 3%, diagnose 3%, general-purpose 3%, +2 more',
  '',
  'Last 7d · 13814 requests · 22 sessions',
  '  63%  Review sessions active over many hours · whole sessions with requests in 8 or more separate hours',
  '  51%  Start fresh when you switch tasks · run /clear',
  '  13%  Check which model "ticket-orchestrator" subagents use',
  '  Top skills: /ship 2%, /minidiff 1%, /frontend-design:frontend-design 1%, /manage-tickets 1%, /one-shot 1%',
  '  Top subagents: ticket-orchestrator 13%, test-author 10%, ship-reviewer 9%, manage-tickets 8%, implement 7%, implementer 6%, general-purpose 3%, one-shot 3%, +5 more',
  '  Top plugins: frontend-design 1%',
  '',
].join('\n');

/** The capture without its "Current session:" line: the week lines are still there. */
export const NO_SESSION_LINE = [
  'You are currently using your subscription to power your Claude Code usage',
  '',
  'Current week (all models): 36% used · day 5 of 7 · resets Dec 18, 7:30pm (Asia/Kolkata)',
  'Current week (Fable): 0% used · resets Dec 18, 7:30pm (Asia/Kolkata)',
  '',
].join('\n');

/** Names from the capture's contributions section that must never appear in any answer (the spec's list). */
export const CONTRIBUTION_NAMES = [
  "What's contributing",
  'Start fresh',
  'Top skills',
  'Top subagents',
  'ship',
  'ticket-orchestrator',
  'test-author',
  'Top plugins',
  'frontend-design',
  'requests',
];

/** The arguments of one start as the stand-in logs them, each in brackets. */
export const USAGE_ARGS = '[-p][--no-session-persistence][/usage]';
export const VERSION_ARGS = '[--version]';

export type StandInKind =
  | 'answers'
  | 'exits 2'
  | 'no session line'
  | 'exits 2, no version'
  | 'never finishes'
  | 'ignores SIGTERM'
  | 'exits 0 when stopped';

export interface Start {
  pid: number;
  ppid: number;
  /** The working folder, symbolic links resolved. */
  cwd: string;
  args: string;
}

export interface StandIn {
  /** Every start of the stand-in, in the order they began. */
  starts: () => Promise<Start[]>;
  /** The starts other than `claude --version`. */
  runs: () => Promise<Start[]>;
  /**
   * The same starts read without giving the event loop a turn, so a check made at once after an answer sees the processes as they were
   * when the answer was given: an awaited read lets Node reap a child that was stopped only after the answer.
   */
  runsNow: () => Start[];
}

function quoted(path: string): string {
  return `'${path}'`;
}

function usagePart(kind: StandInKind, capture: string, noSession: string): string {
  const parts: Record<StandInKind, string> = {
    answers: `cat ${quoted(capture)}; exit 0`,
    'exits 2': `cat ${quoted(capture)}; exit 2`,
    'no session line': `cat ${quoted(noSession)}; exit 0`,
    'exits 2, no version': `cat ${quoted(capture)}; exit 2`,
    // Waits on a stream that never ends; exec keeps the logged pid, so stopping it stops the stand-in.
    'never finishes': 'exec tail -f /dev/null',
    // Never finishes and ignores SIGTERM, the signal the 20 s stop sends first (an ignored signal stays ignored across exec).
    'ignores SIGTERM': ["trap '' TERM", 'exec tail -f /dev/null'].join('\n'),
    // Prints the capture and closes its output, then never finishes until SIGTERM, on which it exits 0: Node then emits 'close'
    // in the same step as 'exit', with code 0 and the capture read.
    'exits 0 when stopped': [
      `cat ${quoted(capture)}`,
      'exec >/dev/null',
      `trap 'kill "$s" 2>/dev/null; exit 0' TERM`,
      'while :; do sleep 1 & s=$!; wait "$s"; done',
    ].join('\n'),
  };
  return parts[kind];
}

function versionPart(kind: StandInKind): string {
  return kind === 'exits 2, no version' ? 'exit 1' : "echo '2.1.348'; exit 0";
}

/** Writes the stand-in `claude` of the kind and puts its folder first on PATH, before the inherited PATH. */
export async function putStandIn(kind: StandInKind): Promise<StandIn> {
  const dir = await tempDir();
  const log = join(dir, 'starts.log');
  const capture = join(dir, 'capture.txt');
  const noSession = join(dir, 'no-session.txt');
  await writeFile(capture, CAPTURE, 'utf8');
  await writeFile(noSession, NO_SESSION_LINE, 'utf8');
  const script = [
    '#!/bin/sh',
    "args=''",
    'for a in "$@"; do args="$args[$a]"; done',
    "printf '%s\\t%s\\t%s\\t%s\\n' \"$$\" \"$PPID\" \"$(pwd -P)\" \"$args\" >> " + quoted(log),
    'if [ "$1" = "--version" ]; then ' + versionPart(kind) + '; fi',
    usagePart(kind, capture, noSession),
    '',
  ].join('\n');
  await writeFile(join(dir, 'claude'), script, { mode: 0o755 });
  vi.stubEnv('PATH', `${dir}${delimiter}${process.env.PATH ?? ''}`);

  const parse = (text: string): Start[] =>
    text
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => {
        const [pid, ppid, cwd, args] = line.split('\t');
        return { pid: Number(pid), ppid: Number(ppid), cwd: cwd ?? '', args: args ?? '' };
      });
  const starts = async (): Promise<Start[]> => (existsSync(log) ? parse(await readFile(log, 'utf8')) : []);
  const notVersion = (start: Start): boolean => start.args !== VERSION_ARGS;
  return {
    starts,
    runs: async () => (await starts()).filter(notVersion),
    runsNow: () => (existsSync(log) ? parse(readFileSync(log, 'utf8')) : []).filter(notVersion),
  };
}

/** A PATH holding one empty folder: no `claude` on it. */
export async function noClaudeOnPath(): Promise<void> {
  vi.stubEnv('PATH', await tempDir());
}

/** Whether a process with the pid is running: signal 0 checks without sending anything. */
export function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return false;
    throw error;
  }
}

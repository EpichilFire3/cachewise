import { watch, type FSWatcher } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Hono } from 'hono';
import { prepareDemo, TICKER_SESSIONS, type Demo } from '../server/demo';
import type { Live } from '../server/live';
import { buildApp } from '../server/start';
import type { RunPowerShell } from '../server/windowsNotify';
import { readTree } from './jsonl';

// The demo of ticket #53 (spec Behaviour 24 to 27, Failure 30 and 31) driven in process: prepareDemo makes
// its own temp folders, and the real app is built on them with Config.demo set, as `cachewise --demo` does.
// closeDemos stops every ticker and live state and removes the demo's folders.

const demos: Demo[] = [];
const lives: Live[] = [];
const watchers: FSWatcher[] = [];

/** prepareDemo, its folders and ticker cleaned up by closeDemos. */
export async function startDemo(startedAt: number): Promise<Demo> {
  const demo = await prepareDemo(startedAt);
  demos.push(demo);
  return demo;
}

export interface DemoRig {
  demo: Demo;
  app: Hono;
  live: Live;
}

/** The real app on the demo's folders in demo mode; `runPowerShell` is the step that starts Windows PowerShell, a fake in tests. */
export async function demoApp(startedAt: number, runPowerShell?: RunPowerShell): Promise<DemoRig> {
  const demo = await startDemo(startedAt);
  const { app, live } = await buildApp({ port: 0, logDir: demo.logDir, homeDir: demo.homeDir, demo: true }, runPowerShell);
  lives.push(live);
  return { demo, app, live };
}

export async function closeDemos(): Promise<void> {
  watchers.splice(0).forEach((watcher) => watcher.close());
  const all = demos.splice(0);
  await Promise.all([...lives.splice(0).map((live) => live.close()), ...all.map((demo) => demo.stopTicker())]);
  await Promise.all(all.flatMap((demo) => [rm(demo.logDir, { recursive: true, force: true }), rm(demo.homeDir, { recursive: true, force: true })]));
}

export interface Entry {
  /** The file's path under the log folder. */
  file: string;
  /** The line's place in its file, from 0. */
  line: number;
  value: Record<string, unknown>;
}

function linesOf(text: string): Record<string, unknown>[] {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** Every entry of every .jsonl file under the log folder. */
export async function entriesOf(logDir: string): Promise<Entry[]> {
  const files = await readTree(logDir);
  return Object.entries(files)
    .filter(([file]) => file.endsWith('.jsonl'))
    .flatMap(([file, text]) => linesOf(text).map((value, line) => ({ file, line, value })));
}

/** An entry's timestamp in milliseconds; NaN when it carries none. */
export function stampOf(entry: Entry): number {
  const at = entry.value['timestamp'];
  return typeof at === 'string' ? Date.parse(at) : NaN;
}

export interface Tick {
  /** 0 for the first ticker session, 1 for the second. */
  session: number;
  at: number;
}

/** The ticker's requests in one ticker session (ledger Ruling 2): its assistant entries stamped at or after `since`. */
export async function sessionRequests(demo: Demo, index: 0 | 1, since: number): Promise<Tick[]> {
  return linesOf(await readFile(join(demo.logDir, TICKER_SESSIONS[index].file), 'utf8'))
    .filter((value) => value['type'] === 'assistant' && typeof value['timestamp'] === 'string')
    .map((value) => ({ session: index, at: Date.parse(value['timestamp'] as string) }))
    .filter((tick) => tick.at >= since);
}

/** The ticker's requests in both ticker sessions, oldest first. */
export async function tickerRequests(demo: Demo, since: number): Promise<Tick[]> {
  const perSession = await Promise.all([sessionRequests(demo, 0, since), sessionRequests(demo, 1, since)]);
  return perSession.flat().sort((a, b) => a.at - b.at);
}

/** Resolves once the ticker has written `count` requests since `since`, read now and on every change of the two ticker files. */
export function untilTickerRequests(demo: Demo, since: number, count: number): Promise<Tick[]> {
  return new Promise((resolve, reject) => {
    const state = { done: false };
    const check = (): void => {
      if (state.done) return;
      tickerRequests(demo, since).then((ticks) => {
        if (state.done || ticks.length < count) return;
        state.done = true;
        resolve(ticks);
      }, reject);
    };
    for (const session of TICKER_SESSIONS) {
      const watcher = watch(join(demo.logDir, session.file));
      watchers.push(watcher);
      watcher.on('change', check);
      watcher.on('error', (error) => reject(error));
    }
    check();
  });
}

/** The session id of a ticker session (ledger Ruling 3): its file's base name without .jsonl. */
export function tickerSessionId(index: 0 | 1): string {
  const file = TICKER_SESSIONS[index].file;
  const base = file.split(/[\\/]/).at(-1) ?? file;
  return base.replace(/\.jsonl$/, '');
}

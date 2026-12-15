import { spawn } from 'node:child_process';
import { watch, type FSWatcher } from 'node:fs';
import { appendFile, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import type { Hono } from 'hono';
import { vi } from 'vitest';
import type { Gate, HookRecord } from '../core/live';
import type { ModelPrice, PriceFile } from '../core/pricing';
import { buildSession, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import { loadHookLog } from '../server/hookLog';
import type { Live, LiveSnapshot } from '../server/live';
import type { LiveResponse } from '../server/liveRoutes';
import { saveSettings, type LiveSettings } from '../server/liveSettings';
import { buildApp } from '../server/start';
import type { RunPowerShell } from '../server/windowsNotify';
import {
  assistant,
  fixtureDirs,
  getJson,
  HOUR,
  humanPrompt,
  jsonl,
  oneSession,
  removeTempDirs,
  SEC,
  toolResult,
  toolUse,
  type Dirs,
  type Usage,
} from './jsonl';

// Builders for the live view, notify hook and recommendation tests (spec Behaviour 23 to 34).
// Pure tests build a SessionView from synthetic transcript text with the price below; server
// tests start the real app over a temporary log folder and home folder.

const LIVE_MODEL = 'model-w';

/** $3 per million input tokens, verified: C = 100,000 wakes for 0.03 now and 0.60 after a 1-hour expiry. */
const LIVE_PRICE: ModelPrice = {
  inputPerM: 3,
  outputPerM: 15,
  write5mMult: 1.25,
  write1hMult: 2,
  readMult: 0.1,
  checked: '2026-11-30',
  verified: true,
};

const LIVE_PRICES: PriceFile = { [LIVE_MODEL]: LIVE_PRICE };

/** Input total 1,000 + 90,000 + 9,000 = 100,000, written for 1 hour; output is not part of it. */
export const WAKE_1H: Usage = { input: 1_000, read: 90_000, write1h: 9_000, output: 5_000 };

/** Input total 100,000, written for 5 minutes. */
export const WAKE_5M: Usage = { input: 1_000, read: 90_000, write5m: 9_000, output: 5_000 };

export function liveReq(id: string, at: number, usage: Usage, stop = 'tool_use', model = LIVE_MODEL): string {
  return assistant({ id, at, model, usage, stop });
}

export function liveSession(lines: string[], id = 'sess-1', subagents: string[][] = []): SessionView {
  return buildSession(
    id,
    'proj-a',
    parseTranscript(jsonl(...lines)),
    subagents.map((runLines, i) => ({ id: `agent-${i}`, parsed: parseTranscript(jsonl(...runLines)) })),
    LIVE_PRICES,
  ).view;
}

export const NO_ADVICE: Gate = { advised: false, history: [], closed: 0 };

export function ctxAt(now: number, gate: Gate = NO_ADVICE, notifyDue: Record<string, number> = {}) {
  return { now, gate: () => gate, notifyDue };
}

/** The text a reader sees: React's text-node comments dropped, tags as spaces, whitespace collapsed, lower case. */
export function textOf(markup: string): string {
  return markup
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export interface Shown {
  title: string;
  body: string;
}

/**
 * Installs a fake browser Notification, the external boundary the bundle declares, holding the given
 * permission; a permission request answers `answer`. Returns what it is asked to show.
 */
export function fakeNotification(permission: NotificationPermission, answer: NotificationPermission = permission): Shown[] {
  const shown: Shown[] = [];
  class FakeNotification {
    static permission: NotificationPermission = permission;
    static requestPermission(): Promise<NotificationPermission> {
      FakeNotification.permission = answer;
      return Promise.resolve(answer);
    }
    onclick: ((event: unknown) => void) | null = null;
    onclose: ((event: unknown) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    onshow: ((event: unknown) => void) | null = null;
    readonly title: string;
    readonly body: string;
    constructor(title: string, options?: NotificationOptions) {
      this.title = title;
      this.body = options?.body ?? '';
      shown.push({ title, body: this.body });
    }
    close(): void {
      return undefined;
    }
  }
  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('window', globalThis);
  return shown;
}

export const SESSION_ID = 'sess-1';
const SESSION_FILE = 'proj-a/sess-1.jsonl';

/**
 * The instant server tests set the clock to. Each server test file freezes Date at it in its own
 * beforeEach (useFakeTimers with toFake Date and shouldAdvanceTime, then setSystemTime), so the
 * server's clock starts here and runs on; transcript times and file modification times are offsets
 * from it, never a read of the real clock.
 */
export const LIVE_NOW = Date.parse('2026-12-08T12:00:00.000Z');

/** Sets the session file's modification time to `at`, the instant the test says it was written. */
export async function touchSession(dirs: Dirs, at: number): Promise<void> {
  await utimes(join(dirs.logDir, SESSION_FILE), new Date(at), new Date(at));
}

/** A log folder holding the one session file, last written at `at`, and an empty home folder. */
export async function sessionDirs(at: number, ...lines: string[]): Promise<Dirs> {
  const dirs = await fixtureDirs(oneSession(...lines));
  await touchSession(dirs, at);
  return dirs;
}

/** A turn that ends at endTs: the agent is waiting for the user from then on. */
export function waitingLines(endTs: number): string[] {
  return [humanPrompt(endTs - 5 * SEC), assistant({ id: 'msg_end', at: endTs, stop: 'end_turn', usage: { write1h: 100_000 } })];
}

/** A turn that ends at endTs, as waitingLines, whose last request wrote 5-minute cache tokens. */
export function waitingLines5m(endTs: number): string[] {
  return [humanPrompt(endTs - 5 * SEC), assistant({ id: 'msg_end', at: endTs, stop: 'end_turn', usage: { write5m: 100_000 } })];
}

/** A turn whose last request, at lastTs, stopped for a tool use and wrote 1-hour cache tokens. */
export function workingLines(lastTs: number): string[] {
  return [
    humanPrompt(lastTs - 5 * SEC),
    assistant({
      id: 'msg_tool',
      at: lastTs,
      stop: 'tool_use',
      usage: { write1h: 100_000 },
      content: [toolUse('toolu_1', 'Bash', { command: 'ls' })],
    }),
  ];
}

/** The tool result of workingLines and a reply that ends the turn, at `at` and 1 s later. */
export function endTurnAppend(at: number): string[] {
  return [toolResult(at, 'toolu_1'), assistant({ id: 'msg_reply', at: at + SEC, stop: 'end_turn', usage: { read: 100_000 } })];
}

/** Settings as the tab left them, the notify hook switched on an hour before LIVE_NOW unless the patch says otherwise. */
export async function seedSettings(homeDir: string, patch: Partial<LiveSettings>): Promise<void> {
  await saveSettings(homeDir, {
    hookRoute: false,
    notifyOn: false,
    notifyBeforeMinutes: 10,
    notifyChannel: 'browser',
    rewriteAlerts: true,
    notifyOnSince: LIVE_NOW - HOUR,
    ...patch,
  });
}

export interface LiveRig extends Dirs {
  app: Hono;
  live: Live;
}

const lives: Live[] = [];
const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
const watchers: FSWatcher[] = [];

/**
 * The real app over the folders; `port` is its configured port, the one the hook snippet posts to. buildApp does not listen on it.
 * `runPowerShell` is a fake of the step that starts Windows PowerShell; with none, Windows notifications are unavailable.
 */
export async function startRig(dirs: Dirs, port = 0, runPowerShell?: RunPowerShell): Promise<LiveRig> {
  const { app, live } = await buildApp({ port, logDir: dirs.logDir, homeDir: dirs.homeDir }, runPowerShell);
  lives.push(live);
  return { ...dirs, app, live };
}

/** Stops one rig's live state, as a server stop does, so the same folders can be started again. */
export function stopRig(rig: LiveRig): void {
  const at = lives.indexOf(rig.live);
  if (at >= 0) lives.splice(at, 1);
  rig.live.close();
}

export async function closeRigs(): Promise<void> {
  watchers.splice(0).forEach((watcher) => watcher.close());
  await Promise.all(readers.splice(0).map((reader) => reader.cancel()));
  lives.splice(0).forEach((live) => live.close());
  await removeTempDirs();
}

/** Appends to the session file and sets its modification time to `at`, the instant of the append. */
export async function appendLines(dirs: Dirs, at: number, ...lines: string[]): Promise<void> {
  await appendFile(join(dirs.logDir, SESSION_FILE), jsonl(...lines));
  await touchSession(dirs, at);
}

export async function sendJson(app: Hono, method: string, path: string, body: string): Promise<Response> {
  return await app.request(path, { method, headers: { 'content-type': 'application/json' }, body });
}

export function liveOf(app: Hono): Promise<LiveResponse> {
  return getJson<LiveResponse>(app, '/api/live');
}

/** Resolves with the work, or rejects once ms have passed: the bound a criterion states. */
export function deadline<T>(ms: number, work: Promise<T>, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what}: not within ${ms} ms`)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** The first live snapshot pushed to subscribers that satisfies pred. */
export function nextLive(live: Live, pred: (snapshot: LiveSnapshot) => boolean): Promise<LiveSnapshot> {
  return new Promise((resolve) => {
    const state: { done: boolean; off: (() => void) | null } = { done: false, off: null };
    state.off = live.subscribe((event) => {
      if (state.done || event.type !== 'live' || !pred(event.snapshot)) return;
      state.done = true;
      state.off?.();
      resolve(event.snapshot);
    });
    if (state.done) state.off?.();
  });
}

/**
 * The first hook-log record that satisfies pred, read through loadHookLog now and again on every change
 * under the home folder, so a record the server writes later is seen without polling. The watch is
 * closed by closeRigs.
 */
export function nextHookRecord(homeDir: string, pred: (record: HookRecord) => boolean): Promise<HookRecord> {
  return new Promise((resolve, reject) => {
    const state = { done: false };
    const watcher = watch(homeDir, { recursive: true });
    watchers.push(watcher);
    const check = (): void => {
      if (state.done) return;
      loadHookLog(homeDir).then(
        (records) => {
          const hit = records.find(pred);
          if (hit === undefined || state.done) return;
          state.done = true;
          watcher.close();
          resolve(hit);
        },
        reject,
      );
    };
    watcher.on('change', check);
    watcher.on('error', (error) => reject(error));
    check();
  });
}

export interface SseEvent {
  event: string;
  data: string;
}

function parseBlock(block: string): SseEvent | null {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith('event:')) event = line.slice('event:'.length).trim();
    if (line.startsWith('data:')) data.push(line.slice('data:'.length).replace(/^ /, ''));
  }
  return data.length === 0 ? null : { event, data: data.join('\n') };
}

export interface EventStream {
  response: Response;
  /** Reads the stream until an event satisfies pred, skipping the others. */
  next: (pred: (event: SseEvent) => boolean) => Promise<SseEvent>;
}

/** Opens GET /api/live/events as a tab does; the stream is cancelled by closeRigs. */
export async function openEvents(app: Hono): Promise<EventStream> {
  const response = await app.request('/api/live/events');
  const body = response.body;
  if (body === null) throw new Error('the event stream has no body');
  const reader = body.getReader();
  readers.push(reader);
  const decoder = new TextDecoder();
  let buffer = '';

  async function next(pred: (event: SseEvent) => boolean): Promise<SseEvent> {
    for (;;) {
      const cut = /\r?\n\r?\n/.exec(buffer);
      if (cut !== null) {
        const block = buffer.slice(0, cut.index);
        buffer = buffer.slice(cut.index + cut[0].length);
        const event = parseBlock(block);
        if (event !== null && pred(event)) return event;
        continue;
      }
      const chunk = await reader.read();
      if (chunk.done) throw new Error('the event stream ended');
      buffer += decoder.decode(chunk.value, { stream: true });
    }
  }

  return { response, next };
}

export interface SnippetHook {
  type: string;
  command: string;
  /** The entry's other fields, kept as the snippet gives them; the PowerShell entry's shell setting is one (ledger Ruling 1: its name is not in the bundle). */
  [field: string]: unknown;
}

/** The hook entries the snippet gives for one Claude Code hook event. */
export function snippetHooks(snippet: string, hookEvent: string): SnippetHook[] {
  const parsed = JSON.parse(snippet) as { hooks?: Record<string, { hooks: SnippetHook[] }[] | undefined> };
  return parsed.hooks?.[hookEvent]?.flatMap((entry) => entry.hooks) ?? [];
}

export function snippetCommand(snippet: string, hookEvent: string): string {
  const command = snippetHooks(snippet, hookEvent)[0]?.command;
  if (command === undefined) throw new Error(`the snippet has no ${hookEvent} command`);
  return command;
}

export interface HookRun {
  code: number | null;
  ms: number;
}

/**
 * Runs a hook command as Claude Code does: through the shell, with the hook input on stdin. Without
 * `env` the command inherits the test runner's environment; with it, the command sees only `env`.
 */
export function runHookCommand(
  command: string,
  input: string = JSON.stringify({ session_id: SESSION_ID, hook_event_name: 'Stop' }),
  env?: NodeJS.ProcessEnv,
): Promise<HookRun> {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const child = spawn('sh', ['-c', command], { stdio: ['pipe', 'ignore', 'ignore'], env: env ?? process.env });
    child.once('error', reject);
    child.once('exit', (code) => resolve({ code, ms: performance.now() - started }));
    // The command may exit before it reads its input; a closed pipe then is not what is measured.
    child.stdin.once('error', () => undefined);
    child.stdin.end(input);
  });
}

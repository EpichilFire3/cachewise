import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import type { Hono } from 'hono';
import type { RequestView, SessionView } from '../core/sessions';
import { createApp } from '../server/app';
import { loadHistory, type History } from '../server/history';

// Synthetic Claude Code transcript builders. Shapes follow the bundle's
// "Externals: the Claude Code transcript format" section. No real transcript is used.

export const SEC = 1000;
export const HOUR = 3600 * SEC;
export const T0 = Date.parse('2026-12-05T10:00:00.000Z');

/** A model id no shipped price file prices, so API fixtures stay independent of prices.json. */
export const MODEL = 'synthetic-model-absent-from-price-file';

/** Marker placed in every text field a transcript can carry; it must never come back out. */
export const PRIVATE = 'private-transcript-text-qx7';

export function iso(ms: number): string {
  return new Date(ms).toISOString();
}

export interface Usage {
  input?: number;
  read?: number;
  write5m?: number;
  write1h?: number;
  /** Cache writes logged without the cache_creation split object. */
  unsplit?: number;
  output?: number;
}

function usageJson(usage: Usage): Record<string, unknown> {
  const base = {
    input_tokens: usage.input ?? 0,
    cache_read_input_tokens: usage.read ?? 0,
    output_tokens: usage.output ?? 0,
  };
  if (usage.unsplit !== undefined) {
    return { ...base, cache_creation_input_tokens: usage.unsplit };
  }
  const write5m = usage.write5m ?? 0;
  const write1h = usage.write1h ?? 0;
  return {
    ...base,
    cache_creation_input_tokens: write5m + write1h,
    cache_creation: { ephemeral_5m_input_tokens: write5m, ephemeral_1h_input_tokens: write1h },
  };
}

export interface AssistantSpec {
  id: string;
  at: number;
  model?: string;
  stop?: string | null;
  usage?: Usage;
  content?: unknown[];
}

export function assistant(spec: AssistantSpec): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp: iso(spec.at),
    message: {
      id: spec.id,
      model: spec.model ?? MODEL,
      role: 'assistant',
      stop_reason: spec.stop === undefined ? 'tool_use' : spec.stop,
      content: spec.content ?? [{ type: 'text', text: 'reply' }],
      usage: usageJson(spec.usage ?? { input: 10, output: 5 }),
    },
  });
}

export interface UserSpec {
  at: number;
  content: string | unknown[];
  origin?: string;
  promptSource?: string;
  isMeta?: boolean;
}

export function user(spec: UserSpec): string {
  const entry: Record<string, unknown> = {
    type: 'user',
    timestamp: iso(spec.at),
    message: { role: 'user', content: spec.content },
  };
  if (spec.origin !== undefined) entry['origin'] = { kind: spec.origin };
  if (spec.promptSource !== undefined) entry['promptSource'] = spec.promptSource;
  if (spec.isMeta !== undefined) entry['isMeta'] = spec.isMeta;
  return JSON.stringify(entry);
}

/** A typed human prompt. */
export function humanPrompt(at: number, text = 'hello'): string {
  return user({ at, content: text, origin: 'human', promptSource: 'typed' });
}

export function toolResult(at: number, toolUseId: string, text = 'ok'): string {
  return user({ at, content: [{ type: 'tool_result', tool_use_id: toolUseId, content: text }] });
}

export function taskNotificationText(toolUseId: string, summary = 'done'): string {
  return [
    '<task-notification>',
    '<task-id>task-1</task-id>',
    `<tool-use-id>${toolUseId}</tool-use-id>`,
    '<status>completed</status>',
    `<summary>${summary}</summary>`,
    '</task-notification>',
  ].join('\n');
}

export function taskNotification(at: number, toolUseId: string, summary = 'done'): string {
  return user({ at, content: taskNotificationText(toolUseId, summary), origin: 'task-notification' });
}

export function compaction(at: number): string {
  return JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: iso(at) });
}

export function toolUse(id: string, name: string, input: Record<string, unknown>): unknown {
  return { type: 'tool_use', id, name, input };
}

export function jsonl(...lines: string[]): string {
  return lines.map((line) => `${line}\n`).join('');
}

const roots: string[] = [];

export async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'cachewise-test-'));
  roots.push(dir);
  return dir;
}

export async function removeTempDirs(): Promise<void> {
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
}

export type Files = Record<string, string>;

export async function writeTree(root: string, files: Files): Promise<void> {
  for (const [rel, content] of Object.entries(files)) {
    const path = join(root, rel);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
}

/** Every file under root, keyed by its path relative to root. */
export async function readTree(root: string): Promise<Files> {
  const out: Files = {};
  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(path);
      } else {
        out[relative(root, path)] = await readFile(path, 'utf8');
      }
    }
  }
  await walk(root);
  return out;
}

export interface Dirs {
  logDir: string;
  homeDir: string;
}

/** A fresh log folder holding the given files (paths relative to it) and an empty home folder. */
export async function fixtureDirs(files: Files): Promise<Dirs> {
  const root = await tempDir();
  const dirs: Dirs = { logDir: join(root, 'logs'), homeDir: join(root, 'home') };
  await mkdir(dirs.logDir, { recursive: true });
  await mkdir(dirs.homeDir, { recursive: true });
  await writeTree(dirs.logDir, files);
  return dirs;
}

export interface Loaded extends Dirs {
  history: History;
  app: Hono;
}

export async function loadDirs(dirs: Dirs): Promise<Loaded> {
  const history = await loadHistory(dirs.logDir, dirs.homeDir);
  return { ...dirs, history, app: createApp(history, dirs.homeDir) };
}

export async function loadFixture(files: Files): Promise<Loaded> {
  return loadDirs(await fixtureDirs(files));
}

/** One session file in one project folder. */
export function oneSession(...lines: string[]): Files {
  return { 'proj-a/sess-1.jsonl': jsonl(...lines) };
}

export async function getJson<T>(app: Hono, path: string): Promise<T> {
  const response = await app.request(path);
  return (await response.json()) as T;
}

export function detailPath(id: string): string {
  return `/api/sessions/${encodeURIComponent(id)}`;
}

/** GET /api/sessions/:id for the only session of a fixture; the id is read from the loaded history. */
export async function onlySessionDetail(loaded: Loaded): Promise<SessionView> {
  return getJson<SessionView>(loaded.app, detailPath(loaded.history.sessions[0]!.id));
}

/** The id of the only session of a fixture, read from the loaded history. */
export function onlyId(loaded: Loaded): string {
  const found = loaded.history.sessions[0];
  if (found === undefined) throw new Error('the fixture has no session');
  return found.id;
}

/** The requests of a session detail's own timelines, or of one subagent run's. */
export const own = (body: { timelines: { requests: RequestView[] }[] }): RequestView[] => body.timelines.flatMap((t) => t.requests);

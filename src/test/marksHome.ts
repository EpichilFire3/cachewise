import type { Hono } from 'hono';
import type { Mark, MarkChange } from '../core/marks';
import type { ContinueResponse, SessionsResponse } from '../server/app';
import { assistant, getJson, HOUR, jsonl, readTree, T0, type Files } from './jsonl';
import { sendJson } from './liveFixtures';

// Two sessions, the marks route and the files the marks are kept in, for the tests of the real app (ticket #76).

/** The instant the tests set the clock to: long after the sessions' requests. */
export const AT = T0 + 72 * HOUR;

/** sess-1 and sess-2, each with one priced request of its own. */
export const TWO: Files = {
  'proj-a/sess-1.jsonl': jsonl(assistant({ id: 'msg_1', at: T0, model: 'claude-sonnet-5-5', usage: { write1h: 90_000 } })),
  'proj-a/sess-2.jsonl': jsonl(assistant({ id: 'msg_2', at: T0 + HOUR, model: 'claude-sonnet-5-5', usage: { write1h: 50_000 } })),
};

export interface Answered {
  status: number;
  body: unknown;
}

/** PUT /api/marks with this body, sent as it is. */
export async function putRaw(app: Hono, body: string): Promise<{ status: number }> {
  const response = await sendJson(app, 'PUT', '/api/marks', body);
  await response.arrayBuffer();
  return { status: response.status };
}

export async function putMarks(app: Hono, ids: string[], change: MarkChange): Promise<Answered> {
  const response = await sendJson(app, 'PUT', '/api/marks', JSON.stringify({ ids, change }));
  const text = await response.text();
  return { status: response.status, body: response.ok ? (JSON.parse(text) as unknown) : text };
}

/** The marks each session carries in the list, by id; null for a session that carries none. */
export async function marksIn(app: Hono, path: '/api/continue' | '/api/sessions'): Promise<Record<string, Mark | null>> {
  const { sessions } = await getJson<ContinueResponse | SessionsResponse>(app, path);
  return Object.fromEntries(sessions.map((s) => [s.id, s.marks ?? null]));
}

/** Every file of the home folder whose name starts with "marks", by name. */
export async function marksFiles(homeDir: string): Promise<Files> {
  return Object.fromEntries(Object.entries(await readTree(homeDir)).filter(([name]) => name.startsWith('marks')));
}

/** What marks.json holds; null when there is no such file. */
export async function keptMarks(homeDir: string): Promise<unknown> {
  const text = (await marksFiles(homeDir))['marks.json'];
  return text === undefined ? null : (JSON.parse(text) as unknown);
}

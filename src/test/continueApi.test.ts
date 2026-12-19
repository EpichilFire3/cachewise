import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Window } from '../core/pricing';
import type { ContinueResponse, SessionsResponse } from '../server/app';
import { startServer, type Running } from '../server/start';
import { assistant, fixtureDirs, getJson, HOUR, humanPrompt, jsonl, loadFixture, oneSession, readTree, removeTempDirs, T0, tempDir, type Files, type Usage } from './jsonl';
import { send } from './liveFixtures';
import { withOrigin } from './origins';
import { MIN } from './replayFixtures';
import { customTitle, runPaths } from './titles';

// Ticket #75, GET /api/continue: spec e5-continue-screen Behaviour 5 (a card for every session with a request
// of its own, forks included), Failure 33, 35 and 36, and Data flow, Opening Continue, step 2 (what a card is
// given). claude-sonnet-5-5 in the shipped price file, as sessionNames.test.ts reads it: input 2 per million,
// read x0.05, 5-minute write x1.25, 1-hour write x2.

let running: Running | undefined;

afterEach(async () => {
  await running?.close();
  running = undefined;
  await removeTempDirs();
});

const PRICED = 'claude-sonnet-5-5';
const FOLDER = '/home/u/work/orrery';

async function continueOf(files: Files): Promise<ContinueResponse> {
  const loaded = await loadFixture(files);
  return getJson<ContinueResponse>(loaded.app, '/api/continue');
}

/** A request of the session beside the one under test. */
const OTHER: Files = { 'proj-a/other.jsonl': jsonl(assistant({ id: 'msg_o', at: T0 })) };

/** A session that only typed a prompt, its one request made by a subagent. */
const run = runPaths('proj-a', 'lone', 'agent-a1');
const SUBAGENT_ONLY: Files = { [run.session]: jsonl(humanPrompt(T0)), [run.run]: jsonl(assistant({ id: 'msg_a', at: T0 + MIN })) };

/** A line as a fork's file holds it when it was copied from the source session. */
const copied = (line: string): string =>
  withOrigin(line, { sessionId: 'lone', uuid: 'copy-uuid-0', forkedFrom: { sessionId: 'source-1', messageUuid: 'source-uuid-0' } });

describe('GET /api/continue', () => {
  it('gives the names of the session and the facts of its own last request', async () => {
    const paths = runPaths('proj-a', 'sess-1', 'agent-a1');
    const inFolder = (line: string): string => withOrigin(line, { cwd: FOLDER });

    const body = await continueOf({
      [paths.session]: jsonl(
        customTitle('Lens study', 'sess-1'),
        inFolder(assistant({ id: 'msg_1', at: T0, model: PRICED, usage: { write1h: 1_000 } })),
        inFolder(assistant({ id: 'msg_2', at: T0 + 10 * MIN, model: PRICED, usage: { input: 10_000, read: 900_000, write1h: 90_000, output: 700 } })),
      ),
      [paths.run]: jsonl(assistant({ id: 'msg_a', at: T0 + 30 * MIN, usage: { input: 5 } })),
    });

    expect(
      body.sessions.map(({ id, title, project, projectPath, startTs, forkedFrom, lastTs, model, tokens }) => ({
        id,
        title,
        project,
        projectPath,
        startTs,
        forkedFrom,
        lastTs,
        model,
        tokens,
      })),
    ).toEqual([
      {
        id: 'sess-1',
        title: 'Lens study',
        project: 'orrery',
        projectPath: FOLDER,
        startTs: T0,
        forkedFrom: null,
        lastTs: T0 + 10 * MIN,
        model: PRICED,
        tokens: { input: 10_000, read: 900_000, write: 90_000 },
      },
    ]);
  });

  // 1,000,000 tokens: 0.10 from the cache, 2.50 written for 5 minutes, 4.00 written for 1 hour.
  const windows: { name: string; usage: Usage; window: Window; expiresAt: number; cold: number }[] = [
    { name: 'a 5-minute write', usage: { input: 10_000, read: 900_000, write5m: 90_000 }, window: '5m', expiresAt: T0 + 5 * MIN, cold: 2.5 },
    { name: 'a 1-hour write', usage: { input: 10_000, read: 900_000, write1h: 90_000 }, window: '1h', expiresAt: T0 + HOUR, cold: 4 },
  ];

  it.each(windows)('ends the window and prices the wake of $name', async ({ usage, window, expiresAt, cold }) => {
    const body = await continueOf(oneSession(assistant({ id: 'msg_1', at: T0, model: PRICED, usage })));

    expect(body.sessions.map((s) => ({ window: s.window, expiresAt: s.expiresAt, tokens: s.wake?.tokens, now: s.wake?.now.point, cold: s.wake?.cold.point }))).toEqual([
      { window, expiresAt, tokens: 1_000_000, now: expect.closeTo(0.1, 9), cold: expect.closeTo(cold, 9) },
    ]);
  });

  // MODEL of jsonl.ts, the default, is in no price file.
  it('gives no wake costs for a model with no price', async () => {
    const body = await continueOf(oneSession(assistant({ id: 'msg_1', at: T0 })));

    expect(body.sessions.map((s) => s.wake)).toEqual([null]);
  });

  const without: { name: string; files: Files }[] = [
    { name: 'a session with prompts only', files: { 'proj-a/lone.jsonl': jsonl(humanPrompt(T0)) } },
    { name: 'a session with subagent requests only', files: SUBAGENT_ONLY },
    { name: 'a fork with copied requests only', files: { 'proj-a/lone.jsonl': jsonl(copied(assistant({ id: 'msg_c', at: T0 }))) } },
  ];

  it.each(without)('leaves out $name', async ({ files }) => {
    const body = await continueOf({ ...OTHER, ...files });

    expect(body.sessions.map((s) => s.id)).toEqual(['other']);
  });

  it('gives a fork with a request of its own a card', async () => {
    const body = await continueOf({ 'proj-a/lone.jsonl': jsonl(copied(assistant({ id: 'msg_c', at: T0 })), assistant({ id: 'msg_f', at: T0 + HOUR })) });

    expect(body.sessions.map((s) => ({ id: s.id, forkedFrom: s.forkedFrom, lastTs: s.lastTs }))).toEqual([
      { id: 'lone', forkedFrom: { id: 'source-1', session: null }, lastTs: T0 + HOUR },
    ]);
  });

  it('answers not found with the folder checked when the log folder is empty', async () => {
    const loaded = await loadFixture({});

    const response = await loaded.app.request('/api/continue');

    const body = (await response.json()) as ContinueResponse;
    expect({ status: response.status, found: body.found, logDir: body.logDir, sessions: body.sessions }).toEqual({
      status: 200,
      found: false,
      logDir: loaded.logDir,
      sessions: [],
    });
  });

  it('writes nothing to the log folder or the home folder', async () => {
    const loaded = await loadFixture(oneSession(assistant({ id: 'msg_1', at: T0 })));
    const before = { logs: await readTree(loaded.logDir), home: await readTree(loaded.homeDir) };

    const response = await loaded.app.request('/api/continue');

    expect({ status: response.status, logs: await readTree(loaded.logDir), home: await readTree(loaded.homeDir) }).toEqual({ status: 200, ...before });
  });

  // The refusal's form is foreignRequests.test.ts's: 403 and none of the tool's data.
  it('is refused for a foreign Host', async () => {
    const dirs = await fixtureDirs(oneSession(assistant({ id: 'msg_1', at: T0 })));
    const uiDir = join(await tempDir(), 'ui');
    await mkdir(uiDir, { recursive: true });
    await writeFile(join(uiDir, 'index.html'), '<!doctype html><title>cachewise</title>');
    running = await startServer({ port: 0, ...dirs }, uiDir);

    const answer = await send(running.port, { method: 'GET', path: '/api/continue', host: `evil.example:${running.port}` });

    expect({ status: answer.status, leaks: JSON.stringify(answer.body).includes('sess-1') }).toEqual({ status: 403, leaks: false });
  });
});

describe('GET /api/sessions', () => {
  it('keeps a session with subagent requests only', async () => {
    const loaded = await loadFixture({ ...OTHER, ...SUBAGENT_ONLY });

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.sessions.map((s) => s.id).sort()).toEqual(['lone', 'other']);
  });
});

import { constants } from 'node:fs';
import { access, mkdir, symlink } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { delimiter, join } from 'node:path';
import type { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveResponse } from '../server/liveRoutes';
import { fixtureDirs, tempDir, type Dirs } from './jsonl';
import {
  appendLines,
  closeRigs,
  deadline,
  endTurnAppend,
  LIVE_NOW,
  liveOf,
  nextLive,
  runHookCommand,
  seedSettings,
  sendJson,
  sessionDirs,
  SESSION_ID,
  snippetCommand,
  startRig,
  workingLines,
  type LiveRig,
} from './liveFixtures';
import { MIN } from './replayFixtures';

// Ticket #19 (bug, no spec; the ticket body is the authority). The hook snippet shown in Settings
// sends the session id and nothing else, extracting it with sed and posting it with curl; a payload
// with no session id posts nothing; the hook route still accepts the whole payload the earlier snippet
// sent; the snippet's address is 127.0.0.1 and the configured port whatever Host header Settings was
// read with. The snippet's requests are received by a listener on 127.0.0.1 at the configured port,
// standing in for "any other local process listening on the port"; where a test needs the real route,
// the listener hands the request to the real app. Hook commands run through sh with an environment
// holding only PATH (ledger Ruling: no proxy variable or curlrc can reroute 127.0.0.1). The clock is
// frozen at LIVE_NOW and runs on (Date only), as in the other server tests.

const FULL_ID = '3f2b1c9e-8d4a-4e6f-9b1a-2c3d4e5f6a7b';

/** Any port: buildApp does not listen, it only builds the snippet from it. */
const CONFIGURED_PORT = 47213;

function promptPayload(sessionId: string): string {
  return JSON.stringify({
    session_id: sessionId,
    transcript_path: `/home/someone/.claude/projects/-work-my-app/${sessionId}.jsonl`,
    cwd: '/work/my app',
    permission_mode: 'default',
    hook_event_name: 'UserPromptSubmit',
    prompt: 'fix the "quoted" bug\nin C:\\src\\app and keep it private',
  });
}

function stopPayload(sessionId: string): string {
  return JSON.stringify({
    session_id: sessionId,
    transcript_path: `/home/someone/.claude/projects/-work-my-app/${sessionId}.jsonl`,
    cwd: '/work/my app',
    permission_mode: 'default',
    hook_event_name: 'Stop',
    stop_hook_active: false,
  });
}

interface Received {
  method: string;
  path: string;
  body: string;
}

interface Listener {
  port: number;
  /** The real app each request is handed to; null: the listener answers 200 {"ok":true} itself. */
  target: { app: Hono | null };
  /** The next request not yet taken, in arrival order. */
  next: () => Promise<Received>;
}

const servers: Server[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    ),
  );
  await closeRigs();
});

async function answer(target: { app: Hono | null }, got: Received): Promise<{ status: number; body: string }> {
  if (target.app === null) return { status: 200, body: '{"ok":true}' };
  const response = await target.app.request(got.path, { method: got.method, headers: { 'content-type': 'application/json' }, body: got.body });
  return { status: response.status, body: await response.text() };
}

/** An HTTP listener on 127.0.0.1 that records every request it receives. */
function openListener(): Promise<Listener> {
  const target: { app: Hono | null } = { app: null };
  const arrived: Received[] = [];
  const waiting: ((got: Received) => void)[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const got: Received = { method: req.method ?? '', path: req.url ?? '', body: Buffer.concat(chunks).toString('utf8') };
      const waiter = waiting.shift();
      if (waiter === undefined) arrived.push(got);
      else waiter(got);
      answer(target, got).then(
        (out) => {
          res.writeHead(out.status, { 'content-type': 'application/json' });
          res.end(out.body);
        },
        () => {
          res.writeHead(500);
          res.end();
        },
      );
    });
  });
  servers.push(server);
  const next = (): Promise<Received> =>
    new Promise((resolve) => {
      const got = arrived.shift();
      if (got === undefined) waiting.push(resolve);
      else resolve(got);
    });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('no port'));
        return;
      }
      resolve({ port: address.port, target, next });
    });
  });
}

interface BridgedRig extends LiveRig {
  listener: Listener;
}

/** The real app configured with the listener's port, so the snippet it shows posts to the listener. */
async function bridgedRig(dirs: Dirs): Promise<BridgedRig> {
  const listener = await openListener();
  const rig = await startRig(dirs, listener.port);
  return { ...rig, listener };
}

/** The environment hook commands run with here: only the runner's PATH (ledger Ruling). */
const ONLY_PATH = { PATH: process.env['PATH'] ?? '' };

async function findProgram(name: string): Promise<string> {
  const dirs = (process.env['PATH'] ?? '').split(delimiter).filter((dir) => dir !== '');
  for (const dir of dirs) {
    const path = join(dir, name);
    const found = await access(path, constants.X_OK).then(
      () => true,
      () => false,
    );
    if (found) return path;
  }
  throw new Error(`${name} is not on the PATH of the test runner`);
}

/** A folder holding only sed, curl and sh, for a PATH on which every other program is missing. */
async function sedCurlShOnly(): Promise<string> {
  const bin = join(await tempDir(), 'bin');
  await mkdir(bin);
  for (const name of ['sed', 'curl', 'sh']) {
    await symlink(await findProgram(name), join(bin, name));
  }
  return bin;
}

function valuesOf(body: string): unknown[] {
  return Object.values(JSON.parse(body) as Record<string, unknown>);
}

describe('hook snippet body', () => {
  const payloads: { hook: string; payload: string }[] = [
    { hook: 'UserPromptSubmit', payload: promptPayload(FULL_ID) },
    { hook: 'Stop', payload: stopPayload(FULL_ID) },
  ];

  // AC1: the request body holds the session id and no other field of the hook payload.
  it.each(payloads)('posts only the session id for a whole $hook hook payload', async ({ hook, payload }) => {
    const rig = await bridgedRig(await fixtureDirs({}));
    const command = snippetCommand((await liveOf(rig.app)).hookSnippet, hook);

    await runHookCommand(command, payload, ONLY_PATH);

    const got = await deadline(2_000, rig.listener.next(), 'the snippet request');
    expect(valuesOf(got.body)).toEqual([FULL_ID]);
  }, 10_000);

  // AC2: the snippet calls no program other than sed, curl and the shell. Ledger Ruling: a program
  // called by absolute path is not caught.
  it('posts only the session id with only sed, curl and the shell on the PATH', async () => {
    const rig = await bridgedRig(await fixtureDirs({}));
    const command = snippetCommand((await liveOf(rig.app)).hookSnippet, 'UserPromptSubmit');
    const bin = await sedCurlShOnly();

    await runHookCommand(command, promptPayload(FULL_ID), { PATH: bin });

    const got = await deadline(2_000, rig.listener.next(), 'the snippet request with only sed, curl and sh');
    expect(valuesOf(got.body)).toEqual([FULL_ID]);
  }, 10_000);

  const noId: { name: string; payload: string }[] = [
    {
      name: 'no session_id key',
      payload: JSON.stringify({ transcript_path: '/home/someone/t.jsonl', cwd: '/work/my app', hook_event_name: 'UserPromptSubmit', prompt: 'hello' }),
    },
    {
      name: 'a null session_id',
      payload: JSON.stringify({ session_id: null, transcript_path: '/home/someone/t.jsonl', cwd: '/work/my app', hook_event_name: 'UserPromptSubmit', prompt: 'hello' }),
    },
    { name: 'an empty input', payload: '' },
  ];

  // AC2: a hook payload with no session id makes no request. Ledger Ruling: absence is proven by a
  // sentinel run with a session id after it; the first request the listener sees must be the sentinel's.
  it.each(noId)('posts nothing for a hook payload with $name', async ({ payload }) => {
    const rig = await bridgedRig(await fixtureDirs({}));
    const command = snippetCommand((await liveOf(rig.app)).hookSnippet, 'UserPromptSubmit');

    await runHookCommand(command, payload, ONLY_PATH);
    await runHookCommand(command, promptPayload(FULL_ID), ONLY_PATH);

    const first = await deadline(2_000, rig.listener.next(), 'the first snippet request');
    expect(valuesOf(first.body)).toEqual([FULL_ID]);
  }, 10_000);

  // The hook command's own comment: the session id is held to a safe alphabet because it is spliced
  // into a JSON body and a shell word (core profile rule 22). An id holding a command substitution, a
  // space, a backslash and a double quote makes no request (sentinel pattern above) and runs nothing:
  // the substitution would create the marker file.
  it('posts nothing and runs nothing for a session_id outside the safe alphabet (command substitution, space, backslash, double quote)', async () => {
    const rig = await bridgedRig(await fixtureDirs({}));
    const command = snippetCommand((await liveOf(rig.app)).hookSnippet, 'UserPromptSubmit');
    const marker = join(await tempDir(), 'executed');

    await runHookCommand(command, promptPayload(`sess $(touch ${marker}) a\\b"c`), ONLY_PATH);
    await runHookCommand(command, promptPayload(FULL_ID), ONLY_PATH);

    const first = await deadline(2_000, rig.listener.next(), 'the first snippet request');
    const executed = await access(marker).then(
      () => true,
      () => false,
    );
    expect({ first: valuesOf(first.body), executed }).toEqual({ first: [FULL_ID], executed: false });
  }, 10_000);

  // AC1 through the real route: the body the snippet posts names the session for the server. Behaviour
  // 26 bound: with the hook route on, the card reflects a hook event within 1 second. Partial: the file
  // watcher may notice the append within the bound on its own.
  it('changes the card within 1 second when the snippet posts a Stop hook event with the hook route on', async () => {
    const last = LIVE_NOW - 2 * MIN;
    const dirs = await sessionDirs(last, ...workingLines(last));
    await seedSettings(dirs.homeDir, { hookRoute: true });
    const rig = await bridgedRig(dirs);
    rig.listener.target.app = rig.app;
    const command = snippetCommand((await liveOf(rig.app)).hookSnippet, 'Stop');
    const changed = nextLive(rig.live, (s) => s.cards[0]?.state === 'waiting');
    await appendLines(dirs, LIVE_NOW, ...endTurnAppend(LIVE_NOW));

    await runHookCommand(command, stopPayload(SESSION_ID), ONLY_PATH);

    const snapshot = await deadline(1_000, changed, 'the card after the snippet posted');
    expect(snapshot.cards[0]?.state).toBe('waiting');
  }, 10_000);
});

describe('hook snippet address', () => {
  const hosts: { name: string; host: string }[] = [
    { name: 'a foreign name', host: 'attacker.example:8080' },
    { name: 'localhost on another port', host: 'localhost:5999' },
    { name: 'an IPv6 literal', host: '[::1]:80' },
    { name: 'a shell substitution', host: 'a$(id)b' },
  ];

  // AC6: with any Host header, the snippet's address is 127.0.0.1 and the configured port.
  it.each(hosts)('builds the snippet address from 127.0.0.1 and the configured port for Host $name', async ({ host }) => {
    const { app } = await startRig(await fixtureDirs({}), CONFIGURED_PORT);

    const response = await app.request('http://localhost/api/live', { headers: { host } });

    const snippet = ((await response.json()) as LiveResponse).hookSnippet;
    expect({
      loopback: snippetCommand(snippet, 'UserPromptSubmit').includes(`127.0.0.1:${CONFIGURED_PORT}`),
      host: snippet.includes(host),
    }).toEqual({ loopback: true, host: false });
  });

  // AC6, observed by running the snippet: its request reaches 127.0.0.1 at the configured port.
  it('delivers the snippet request to 127.0.0.1 at the configured port when Settings was read with a foreign Host header', async () => {
    const rig = await bridgedRig(await fixtureDirs({}));
    const response = await rig.app.request('http://attacker.example:8080/api/live', { headers: { host: 'attacker.example:8080' } });
    const command = snippetCommand(((await response.json()) as LiveResponse).hookSnippet, 'Stop');

    await runHookCommand(command, stopPayload(FULL_ID), ONLY_PATH);

    const got = await deadline(2_000, rig.listener.next(), 'the snippet request at the configured port');
    expect({ method: got.method, path: got.path }).toEqual({ method: 'POST', path: '/api/hook' });
  }, 10_000);
});

describe('POST /api/hook with a whole hook payload', () => {
  // AC3: a whole hook payload, as the earlier snippet sent, is handled as today.
  it('answers 200 ok to a whole UserPromptSubmit hook payload', async () => {
    const last = LIVE_NOW - 2 * MIN;
    const rig = await startRig(await sessionDirs(last, ...workingLines(last)));

    const response = await sendJson(rig.app, 'POST', '/api/hook', promptPayload(SESSION_ID));

    expect({ status: response.status, body: (await response.json()) as unknown }).toEqual({ status: 200, body: { ok: true } });
  });

  // AC3 with the Behaviour 26 bound, as liveServer.test.ts uses for the earlier short body. Partial:
  // the file watcher may notice the append within the bound on its own.
  it('changes the card within 1 second of a whole Stop hook payload with the hook route on', async () => {
    const last = LIVE_NOW - 2 * MIN;
    const dirs = await sessionDirs(last, ...workingLines(last));
    await seedSettings(dirs.homeDir, { hookRoute: true });
    const rig = await startRig(dirs);
    const changed = nextLive(rig.live, (s) => s.cards[0]?.state === 'waiting');
    await appendLines(rig, LIVE_NOW, ...endTurnAppend(LIVE_NOW));

    await sendJson(rig.app, 'POST', '/api/hook', stopPayload(SESSION_ID));

    const snapshot = await deadline(1_000, changed, 'the card after a whole hook payload');
    expect(snapshot.cards[0]?.state).toBe('waiting');
  }, 10_000);
});

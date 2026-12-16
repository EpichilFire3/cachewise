import { mkdir, writeFile } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer } from '../server/start';
import { fixtureDirs, tempDir } from './jsonl';
import { closeRigs, liveOf, runHookCommand, sendJson, snippetCommand, snippetHooks, startRig } from './liveFixtures';

// Spec Behaviour 27 and Failure 42: Settings shows the exact hook snippet to paste; the hook command
// posts to the local server with a 1-second timeout and always exits with status 0, so a stopped
// server never blocks Claude Code; a hook event with an unknown session or a malformed body is
// ignored and answered with success. Ruling 4: "within about 1 second" is asserted as under 2 s against
// a server that never answers; with the server stopped the limit is checked relative to that run (ticket
// #28 repair), not against the runner's wall clock.

const hanging: { server: Server; sockets: Socket[] }[] = [];

afterEach(async () => {
  await Promise.all(
    hanging.splice(0).map(
      ({ server, sockets }) =>
        new Promise<void>((resolve) => {
          sockets.forEach((s) => s.destroy());
          server.close(() => resolve());
        }),
    ),
  );
  await closeRigs();
});

/** A server on 127.0.0.1 that accepts connections and never answers. */
function neverAnswers(): Promise<number> {
  const sockets: Socket[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
  });
  hanging.push({ server, sockets });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('no port'));
        return;
      }
      resolve(address.port);
    });
  });
}

describe('POST /api/hook', () => {
  const bodies: { name: string; body: string }[] = [
    { name: 'an unknown session', body: '{"session_id":"no-such-session","hook_event_name":"Stop"}' },
    { name: 'a body that is not JSON', body: 'not json{' },
    { name: 'an empty body', body: '' },
    { name: 'an array body', body: '[]' },
    { name: 'no session id', body: '{"hook_event_name":"Stop"}' },
    { name: 'a numeric session id', body: '{"session_id":42}' },
  ];

  it.each(bodies)('answers 200 ok to a hook event with $name', async ({ body }) => {
    const rig = await startRig(await fixtureDirs({}));

    const response = await sendJson(rig.app, 'POST', '/api/hook', body);

    expect({ status: response.status, body: (await response.json()) as unknown }).toEqual({ status: 200, body: { ok: true } });
  });

  it('adds no card for a hook event with an unknown session', async () => {
    const rig = await startRig(await fixtureDirs({}));
    await sendJson(rig.app, 'POST', '/api/hook', '{"session_id":"no-such-session","hook_event_name":"Stop"}');

    const body = await liveOf(rig.app);

    expect(body.cards).toEqual([]);
  });
});

describe('hook snippet', () => {
  const hookEvents: { hook: string }[] = [{ hook: 'Stop' }, { hook: 'UserPromptSubmit' }];

  it.each(hookEvents)('offers a $hook command hook', async ({ hook }) => {
    const rig = await startRig(await fixtureDirs({}));

    const body = await liveOf(rig.app);

    expect(snippetHooks(body.hookSnippet, hook).map((h) => h.type)).toEqual(['command']);
  });

  it.each(hookEvents)('runs the $hook command to exit 0 within about 1 second with the server stopped', async ({ hook }) => {
    const root = await tempDir();
    const dirs = { logDir: join(root, 'logs'), homeDir: join(root, 'home') };
    const uiDir = join(root, 'ui');
    await mkdir(dirs.logDir, { recursive: true });
    await mkdir(dirs.homeDir, { recursive: true });
    await mkdir(uiDir, { recursive: true });
    await writeFile(join(uiDir, 'index.html'), '<!doctype html><title>cachewise</title>');
    const running = await startServer({ port: 0, ...dirs }, uiDir);
    const port = running.port;
    await running.close();
    // The snippet holds the configured port (ticket #19 criterion 6), so the app is built with the
    // stopped server's real port as its configured port: the command then posts to that stopped server.
    const rig = await startRig(dirs, port);
    const snippet = (await liveOf(rig.app)).hookSnippet;

    const run = await runHookCommand(snippetCommand(snippet, hook));

    // The 1-second limit is checked relative to the same command against a server that accepts and never
    // answers, which the 1-second timeout must end: a refused connection ends sooner than that wait, on
    // whatever load the runner is under, so no absolute wall-clock figure is asserted.
    const hangingPort = await neverAnswers();
    const hangingRig = await startRig(await fixtureDirs({}), hangingPort);
    const hangingSnippet = (await liveOf(hangingRig.app)).hookSnippet;
    const hung = await runHookCommand(snippetCommand(hangingSnippet, hook));

    expect({ code: run.code, hungCode: hung.code, endedBeforeTheTimeoutWait: run.ms < hung.ms }).toEqual({
      code: 0,
      hungCode: 0,
      endedBeforeTheTimeoutWait: true,
    });
  }, 20_000);

  it('runs the Stop command to exit 0 within about 1 second against a server that never answers', async () => {
    const port = await neverAnswers();
    // The snippet holds the configured port (ticket #19 criterion 6), so the app is built with the
    // hanging listener's port as its configured port: the command then posts to the listener.
    const rig = await startRig(await fixtureDirs({}), port);
    const snippet = (await liveOf(rig.app)).hookSnippet;

    const run = await runHookCommand(snippetCommand(snippet, 'Stop'));

    expect({ code: run.code, underTwoSeconds: run.ms < 2_000 }).toEqual({ code: 0, underTwoSeconds: true });
  }, 10_000);

  // Spec cachewise-weekend Behaviour 27: a stopped server never blocks Claude Code. Under Git Bash on native
  // Windows, the curl Git for Windows ships (8.1.2 with Git 2.41) takes about 2 s to see a refused connect to
  // 127.0.0.1, because Windows resends the SYN after the reset, so the -m 1 limit is waited out on every hook while
  // cachewise is stopped. On Linux a refused connect ends at once, so the stopped-server run above cannot show it:
  // the command's text is checked for a connect limit of its own, at most half a second.
  it.each(hookEvents)('limits the $hook connect to half a second, apart from the 1-second request limit', async ({ hook }) => {
    const rig = await startRig(await fixtureDirs({}));

    const limit = /--connect-timeout[ =](\d*\.?\d+)/.exec(snippetCommand((await liveOf(rig.app)).hookSnippet, hook));

    expect({ connectLimited: limit !== null, atMostHalfSecond: limit !== null && Number(limit[1]) <= 0.5 }).toEqual({
      connectLimited: true,
      atMostHalfSecond: true,
    });
  });
});

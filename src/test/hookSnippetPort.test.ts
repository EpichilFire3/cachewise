import { mkdir, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readConfig, type Config } from '../server/config';
import type { LiveResponse } from '../server/liveRoutes';
import { startServer, type Running } from '../server/start';
import { fixtureDirs, removeTempDirs, tempDir, type Dirs } from './jsonl';
import { LIVE_NOW, snippetCommand } from './liveFixtures';

// Ticket #24 (bug, no spec; the ticket body is the authority). The hook snippet shown in Settings takes
// its port from the port the server is listening on, not the configured port: with the configured port 0
// (a port chosen by the system), or the port variable set but empty (which reads as 0), the snippet's
// address is 127.0.0.1 and the listening port, not 0; with a fixed configured port it carries that port,
// as today. Settings are read as GET /api/live from the real listening server. The clock is frozen at
// LIVE_NOW and runs on (Date only), as in the other server tests.

const servers: Running[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await removeTempDirs();
});

async function uiDir(): Promise<string> {
  const dir = join(await tempDir(), 'ui');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'index.html'), '<!doctype html><title>cachewise</title>');
  return dir;
}

async function start(config: Config): Promise<Running> {
  const running = await startServer(config, await uiDir());
  servers.push(running);
  return running;
}

/** GET /api/live from the listening server, with the Host header a tab on 127.0.0.1 sends. */
function readSettings(port: number): Promise<LiveResponse> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, method: 'GET', path: '/api/live', headers: { Host: `127.0.0.1:${port}`, Connection: 'close' }, agent: false },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as LiveResponse));
        res.on('error', reject);
      },
    );
    req.once('error', reject);
    req.end();
  });
}

/** The port each hook command of the snippet posts to on 127.0.0.1; null when it names no 127.0.0.1 address. */
function snippetPorts(snippet: string): { UserPromptSubmit: number | null; Stop: number | null } {
  const portOf = (hook: string): number | null => {
    const found = /127\.0\.0\.1:(\d+)/.exec(snippetCommand(snippet, hook));
    return found === null ? null : Number(found[1]);
  };
  return { UserPromptSubmit: portOf('UserPromptSubmit'), Stop: portOf('Stop') };
}

describe('hook snippet address on a started server', () => {
  const systemChosen: { name: string; config: (dirs: Dirs) => Config }[] = [
    { name: 'configured port 0', config: (dirs) => ({ port: 0, ...dirs }) },
    {
      name: 'an empty CACHEWISE_PORT',
      config: (dirs) => readConfig({ CACHEWISE_PORT: '', CACHEWISE_LOG_DIR: dirs.logDir, CACHEWISE_HOME: dirs.homeDir }),
    },
  ];

  // AC1: the address is 127.0.0.1 and the port the server is listening on, not 0.
  it.each(systemChosen)('builds both hook commands with 127.0.0.1 and the listening port for $name', async ({ config }) => {
    const running = await start(config(await fixtureDirs({})));

    const body = await readSettings(running.port);

    expect({ ports: snippetPorts(body.hookSnippet), listening: running.port !== 0 }).toEqual({
      ports: { UserPromptSubmit: running.port, Stop: running.port },
      listening: true,
    });
  }, 10_000);

  // AC2: with a fixed configured port the address carries that port. Ledger Ruling 4: the fixed port is
  // a free one, found by starting on port 0 and closing, as hookRoute.test.ts does.
  it('builds both hook commands with 127.0.0.1 and the fixed configured port', async () => {
    const dirs = await fixtureDirs({});
    const probe = await startServer({ port: 0, ...dirs }, await uiDir());
    const fixed = probe.port;
    await probe.close();
    await start({ port: fixed, ...dirs });

    const body = await readSettings(fixed);

    expect(snippetPorts(body.hookSnippet)).toEqual({ UserPromptSubmit: fixed, Stop: fixed });
  }, 10_000);
});

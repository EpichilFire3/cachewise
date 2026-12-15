import { mkdir, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { createServer, type Server } from 'node:net';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type Running } from '../server/start';
import { fixtureDirs, removeTempDirs, tempDir } from './jsonl';

// Ticket #41, spec Behaviour 2 and Failure 31 at startServer, the seam the bundle names for the command:
// the server on 127.0.0.1 loads the dashboard's interface from the folder it is given, and a port that is
// already in use is an error naming the port (ledger Ruling 5). What the command prints and its exit code
// are main.ts's (ledger matrix, partial rows).

const MARKER = 'cachewise-interface-qx7';

const servers: Running[] = [];
const holders: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(holders.splice(0).map((holder) => new Promise<void>((resolve) => holder.close(() => resolve()))));
  await removeTempDirs();
});

async function uiDir(): Promise<string> {
  const dir = join(await tempDir(), 'ui');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'index.html'), `<!doctype html><title>${MARKER}</title>`);
  return dir;
}

/** GET a path from the listening server, with the Host header a tab on 127.0.0.1 sends. */
function get(port: number, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, method: 'GET', path, headers: { Host: `127.0.0.1:${port}`, Connection: 'close' }, agent: false },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
        res.on('error', reject);
      },
    );
    req.once('error', reject);
    req.end();
  });
}

/** A port on 127.0.0.1 held by another listener for the rest of the test. */
function heldPort(): Promise<number> {
  const holder = createServer();
  holders.push(holder);
  return new Promise((resolve, reject) => {
    holder.once('error', reject);
    holder.listen(0, '127.0.0.1', () => {
      const address = holder.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('no port'));
        return;
      }
      resolve(address.port);
    });
  });
}

describe('startServer', () => {
  it("serves the interface's index page at / on 127.0.0.1", async () => {
    const running = await startServer({ port: 0, ...(await fixtureDirs({})) }, await uiDir());
    servers.push(running);

    const response = await get(running.port, '/');

    expect({ status: response.status, hasInterface: response.body.includes(MARKER) }).toEqual({ status: 200, hasInterface: true });
  }, 10_000);
});

describe('startServer on a port already in use', () => {
  it('refuses to start with an error naming the port', async () => {
    const port = await heldPort();
    const dirs = await fixtureDirs({});
    const ui = await uiDir();

    const started = startServer({ port, ...dirs }, ui).then((running) => {
      servers.push(running);
      return running;
    });

    await expect(started).rejects.toThrow(String(port));
  }, 10_000);
});

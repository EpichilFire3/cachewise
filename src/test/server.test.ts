import { mkdir, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readConfig } from '../server/config';
import { startServer, type Running } from '../server/start';
import { removeTempDirs, tempDir } from './jsonl';

let running: Running | undefined;

afterEach(async () => {
  await running?.close();
  running = undefined;
  await removeTempDirs();
});

async function start(): Promise<Running> {
  const root = await tempDir();
  const logDir = join(root, 'logs');
  const homeDir = join(root, 'home');
  const uiDir = join(root, 'ui');
  await mkdir(logDir, { recursive: true });
  await mkdir(homeDir, { recursive: true });
  await mkdir(uiDir, { recursive: true });
  await writeFile(join(uiDir, 'index.html'), '<!doctype html><title>cachewise</title>');
  // Port 0: an ephemeral port, reported back in Running.port (Ruling 7).
  running = await startServer({ port: 0, logDir, homeDir }, uiDir);
  return running;
}

function probe(host: string, port: number): Promise<'connected' | 'refused' | 'no answer'> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    socket.setTimeout(2000, () => {
      socket.destroy();
      resolve('no answer');
    });
    socket.once('connect', () => {
      socket.destroy();
      resolve('connected');
    });
    socket.once('error', () => {
      socket.destroy();
      resolve('refused');
    });
  });
}

describe('startServer', () => {
  it('accepts connections on 127.0.0.1', async () => {
    const { port } = await start();

    expect(await probe('127.0.0.1', port)).toBe('connected');
  });

  // Spec Failure 46. On Linux all of 127/8 is loopback, so an all-interfaces bind would accept 127.0.0.2 (Ruling 14).
  it('refuses connections on a loopback address other than 127.0.0.1', async () => {
    const { port } = await start();

    expect(await probe('127.0.0.2', port)).toBe('refused');
  });

  // Spec Failure 46: 127.0.0.1 only, so the IPv6 loopback address is refused too.
  it('refuses connections on the IPv6 loopback address ::1', async () => {
    const { port } = await start();

    expect(await probe('::1', port)).toBe('refused');
  });
});

describe('readConfig', () => {
  it('reads port, log folder and home folder from the environment', () => {
    const config = readConfig({ CACHEWISE_PORT: '5001', CACHEWISE_LOG_DIR: '/data/logs', CACHEWISE_HOME: '/data/home' });

    expect(config).toEqual({ port: 5001, logDir: '/data/logs', homeDir: '/data/home' });
  });

  it('defaults the port to 4178', () => {
    expect(readConfig({ HOME: homedir() }).port).toBe(4178);
  });

  it('defaults the log folder to .claude/projects in the home directory', () => {
    expect(readConfig({ HOME: homedir() }).logDir).toBe(join(homedir(), '.claude', 'projects'));
  });

  it('defaults the home folder to .cachewise in the home directory', () => {
    expect(readConfig({ HOME: homedir() }).homeDir).toBe(join(homedir(), '.cachewise'));
  });
});

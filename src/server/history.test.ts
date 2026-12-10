import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PARSER_VERSION } from '../core/transcript';
import { assistant, lines, SECRET_TEXT, typedPrompt } from '../test/fixtures';
import { createApp } from './app';
import { loadHistory } from './history';
import { startServer } from './start';

let root: string;
let logs: string;
let home: string;

const session = (project: string, id: string) => join(logs, project, `${id}.jsonl`);
const body = lines(typedPrompt(0), assistant('m1', 1, { write1h: 100, output: 5 }, 'tool_use'), assistant('m2', 2, { read: 100 }));

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'cachewise-'));
  logs = join(root, 'logs');
  home = join(root, 'home');
  await mkdir(join(logs, 'proj'), { recursive: true });
  for (const id of ['s1', 's2', 's3']) await writeFile(session('proj', id), body);
  await mkdir(join(logs, 'proj', 's1', 'subagents'), { recursive: true });
  for (const run of ['agent-a', 'agent-b']) await writeFile(join(logs, 'proj', 's1', 'subagents', `${run}.jsonl`), body);
});
afterEach(() => rm(root, { recursive: true, force: true }));

describe('loadHistory', () => {
  it('lists 3 sessions, one with 2 subagent runs rolled into its cost', async () => {
    const h = await loadHistory(logs, home);
    expect(h.sessions).toHaveLength(3);
    const s1 = h.sessions.find((s) => s.id === 's1');
    const s2 = h.sessions.find((s) => s.id === 's2');
    expect(s1?.subagents).toHaveLength(2);
    expect(s1?.cost.point).toBeCloseTo((s2?.cost.point ?? 0) * 3, 12);
  });

  it('reads no file on a second start with unchanged files', async () => {
    expect((await loadHistory(logs, home)).filesRead).toBe(5);
    expect((await loadHistory(logs, home)).filesRead).toBe(0);
  });

  it('re-reads a file whose modification time changed', async () => {
    await loadHistory(logs, home);
    const changed = new Date('2030-01-01T00:00:00Z');
    await utimes(session('proj', 's2'), changed, changed);
    expect((await loadHistory(logs, home)).filesRead).toBe(1);
  });

  it('re-reads every file when the parser version differs or the cache is corrupt', async () => {
    await loadHistory(logs, home);
    const path = join(home, 'parse-cache.json');
    const cache = JSON.parse(await readFile(path, 'utf8')) as Record<string, { parsed: { parserVersion: number } }>;
    for (const entry of Object.values(cache)) entry.parsed.parserVersion = PARSER_VERSION + 1;
    await writeFile(path, JSON.stringify(cache));
    expect((await loadHistory(logs, home)).filesRead).toBe(5);
    await writeFile(path, '{not json');
    expect((await loadHistory(logs, home)).filesRead).toBe(5);
  });

  it('reports no logs for a missing folder and names it', async () => {
    const h = await loadHistory(join(root, 'missing'), home);
    expect(h).toMatchObject({ found: false, logDir: join(root, 'missing') });
  });

  it('puts no transcript text in the parse cache', async () => {
    await loadHistory(logs, home);
    expect(await readFile(join(home, 'parse-cache.json'), 'utf8')).not.toContain(SECRET_TEXT);
  });

  it.each([['/api/sessions'], ['/api/sessions/s1'], ['/api/settings']])('puts no transcript text in the %s response', async (path) => {
    const app = createApp(await loadHistory(logs, home), home);
    expect(await (await app.request(path)).text()).not.toContain(SECRET_TEXT);
  });

  it('leaves unpriced models out of totals and counts them', async () => {
    await writeFile(session('proj', 's4'), body.replaceAll('claude-sonnet-5-5', 'mystery-model'));
    const h = await loadHistory(logs, home);
    expect(h.sessions.find((s) => s.id === 's4')).toMatchObject({ unpriced: 2, cost: { point: 0 } });
  });
});

describe('startServer', () => {
  it('accepts connections on 127.0.0.1 only', async () => {
    const ui = join(root, 'ui');
    await mkdir(ui);
    await writeFile(join(ui, 'index.html'), '<html></html>');
    const running = await startServer({ port: 0, logDir: logs, homeDir: home }, ui);
    try {
      const res = await fetch(`http://127.0.0.1:${running.port}/api/sessions`);
      expect(res.status).toBe(200);
      const net = await import('node:net');
      const reachable = await new Promise<boolean>((resolve) => {
        const socket = net.connect({ port: running.port, host: '::1' }, () => (socket.destroy(), resolve(true)));
        socket.on('error', () => resolve(false));
      });
      expect(reachable).toBe(false);
    } finally {
      await running.close();
    }
  });
});

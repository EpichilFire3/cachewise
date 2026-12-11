import { mkdir, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SessionsResponse } from '../server/app';
import { loadSettings, type LiveSettings } from '../server/liveSettings';
import { startServer, type Running } from '../server/start';
import { assistant, fixtureDirs, oneSession, removeTempDirs, T0, tempDir } from './jsonl';

// Ticket #16 (DNS rebinding): a request whose Host header is not 127.0.0.1, localhost or [::1] on the
// server's own port is refused with 403 and an empty JSON error body, on every route; a request with a
// method other than GET, HEAD and OPTIONS whose Origin is not the server's own origin is refused the same
// way. Requests with an allowed Host and no Origin, and same-origin requests, behave as today.
// Ruling 1: the refusal body is a JSON error body, an object that carries none of the tool's data (no
// session, settings or live data); its exact content is not asserted. Ruling 5: ports 1 and 4178 are
// never the bound port.

let running: Running | undefined;

afterEach(async () => {
  await running?.close();
  running = undefined;
  await removeTempDirs();
});

interface Started {
  port: number;
  homeDir: string;
}

/** The real server on an ephemeral port over a log folder holding one session with one request. */
async function start(): Promise<Started> {
  const dirs = await fixtureDirs(oneSession(assistant({ id: 'msg_1', at: T0 })));
  const uiDir = join(await tempDir(), 'ui');
  await mkdir(uiDir, { recursive: true });
  await writeFile(join(uiDir, 'index.html'), '<!doctype html><title>cachewise</title>');
  running = await startServer({ port: 0, ...dirs }, uiDir);
  return { port: running.port, homeDir: dirs.homeDir };
}

interface Call {
  method: string;
  path: string;
  host: string;
  origin?: string;
  body?: string;
}

interface Answer {
  status: number;
  mediaType: string;
  /** The body parsed as JSON, or its raw text when it is not JSON; empty for an event stream. */
  body: unknown;
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) return text;
    throw error;
  }
}

/**
 * Sends one request to the server over node:http, which sends the Host header named here (fetch would
 * derive it from the URL). An event stream is cut at its headers so a stream that opens cannot hang.
 */
function send(port: number, call: Call): Promise<Answer> {
  const headers: Record<string, string> = { Host: call.host, Connection: 'close' };
  if (call.origin !== undefined) headers['Origin'] = call.origin;
  if (call.body !== undefined) headers['Content-Type'] = 'application/json';
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method: call.method, path: call.path, headers, agent: false }, (res) => {
      const status = res.statusCode ?? 0;
      const mediaType = (res.headers['content-type'] ?? '').split(';')[0]!.trim();
      if (mediaType === 'text/event-stream') {
        resolve({ status, mediaType, body: '' });
        res.destroy();
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => resolve({ status, mediaType, body: parsed(Buffer.concat(chunks).toString('utf8')) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(call.body);
  });
}

/** Names that only the tool's own data carries: the seeded request id and the session, settings and live fields. */
const DATA_MARKERS = ['msg_1', 'sessions', 'requestCount', 'settings', 'hookRoute', 'notifyOn', 'notifyMinutes'];

/** The status of a refusal, whether its body is a JSON error body (an object), and which data markers it leaks. */
function refusal(answer: Answer): { status: number; jsonErrorBody: boolean; leaks: string[] } {
  const body = answer.body;
  const jsonErrorBody = typeof body === 'object' && body !== null && !Array.isArray(body);
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status: answer.status, jsonErrorBody, leaks: DATA_MARKERS.filter((marker) => text.includes(marker)) };
}

type Fields = Pick<LiveSettings, 'hookRoute' | 'notifyOn' | 'notifyMinutes'>;

async function savedFields(homeDir: string): Promise<Fields> {
  const settings = await loadSettings(homeDir);
  return { hookRoute: settings.hookRoute, notifyOn: settings.notifyOn, notifyMinutes: settings.notifyMinutes };
}

/** Spec Behaviour 26 and 29 (as liveSettings.test.ts asserts): hook route off, notify off, N of 10. */
const DEFAULT_FIELDS: Fields = { hookRoute: false, notifyOn: false, notifyMinutes: 10 };

const CHANGE = JSON.stringify({ hookRoute: true, notifyOn: true, notifyMinutes: 3 });
const CHANGED_FIELDS: Fields = { hookRoute: true, notifyOn: true, notifyMinutes: 3 };

const UNKNOWN_HOOK_EVENT = '{"session_id":"no-such-session","hook_event_name":"Stop"}';

describe('foreign requests', () => {
  describe('Host check', () => {
    it("refuses a GET of the sessions list with Host evil.example on the server's port", async () => {
      const { port } = await start();

      const answer = await send(port, { method: 'GET', path: '/api/sessions', host: `evil.example:${port}` });

      expect(refusal(answer)).toEqual({ status: 403, jsonErrorBody: true, leaks: [] });
    });

    const allowedHosts: { name: string; host: (port: number) => string }[] = [
      { name: '127.0.0.1', host: (port) => `127.0.0.1:${port}` },
      { name: 'localhost', host: (port) => `localhost:${port}` },
      { name: '[::1]', host: (port) => `[::1]:${port}` },
    ];

    it.each(allowedHosts)("answers the sessions list as today for Host $name on the server's port", async ({ host }) => {
      const { port } = await start();

      const answer = await send(port, { method: 'GET', path: '/api/sessions', host: host(port) });

      expect({ status: answer.status, requests: (answer.body as SessionsResponse).sessions.map((s) => s.requestCount) }).toEqual({
        status: 200,
        requests: [1],
      });
    });

    it("serves the built interface as today for Host localhost on the server's port", async () => {
      const { port } = await start();

      const answer = await send(port, { method: 'GET', path: '/', host: `localhost:${port}` });

      expect({ status: answer.status, body: answer.body }).toEqual({ status: 200, body: expect.stringContaining('<title>cachewise</title>') });
    });

    it("answers the live view as today for Host [::1] on the server's port", async () => {
      const { port } = await start();

      const answer = await send(port, { method: 'GET', path: '/api/live', host: `[::1]:${port}` });

      const settings = (answer.body as { settings: LiveSettings }).settings;
      expect({
        status: answer.status,
        settings: { hookRoute: settings.hookRoute, notifyOn: settings.notifyOn, notifyMinutes: settings.notifyMinutes },
      }).toEqual({ status: 200, settings: DEFAULT_FIELDS });
    });

    it("opens the live event stream for Host 127.0.0.1 on the server's port", async () => {
      const { port } = await start();

      const answer = await send(port, { method: 'GET', path: '/api/live/events', host: `127.0.0.1:${port}` });

      expect({ status: answer.status, mediaType: answer.mediaType }).toEqual({ status: 200, mediaType: 'text/event-stream' });
    });

    it('refuses the live event stream for a foreign Host without opening it', async () => {
      const { port } = await start();

      const answer = await send(port, { method: 'GET', path: '/api/live/events', host: `evil.example:${port}` });

      expect(refusal(answer)).toEqual({ status: 403, jsonErrorBody: true, leaks: [] });
    });

    const everyRoute: { route: string; method: string; path: string; body?: string }[] = [
      { route: 'the built interface', method: 'GET', path: '/' },
      { route: 'the live view', method: 'GET', path: '/api/live' },
      { route: 'the settings', method: 'GET', path: '/api/settings' },
      { route: 'a hook POST', method: 'POST', path: '/api/hook', body: UNKNOWN_HOOK_EVENT },
      { route: 'a PUT of the live settings', method: 'PUT', path: '/api/live/settings', body: CHANGE },
    ];

    it.each(everyRoute)("refuses $route for Host evil.example on the server's port", async ({ method, path, body }) => {
      const { port } = await start();

      const answer = await send(port, { method, path, host: `evil.example:${port}`, body });

      expect(refusal(answer)).toEqual({ status: 403, jsonErrorBody: true, leaks: [] });
    });

    const foreignHosts: { name: string; host: (port: number) => string }[] = [
      { name: 'evil.example with no port', host: () => 'evil.example' },
      { name: "127.0.0.2 on the server's port", host: (port) => `127.0.0.2:${port}` },
      { name: "localhost.evil.example on the server's port", host: (port) => `localhost.evil.example:${port}` },
      { name: "evil.localhost on the server's port", host: (port) => `evil.localhost:${port}` },
      { name: '127.0.0.1 on another port', host: () => '127.0.0.1:1' },
      { name: 'localhost on the default port 4178 when the server is bound elsewhere', host: () => 'localhost:4178' },
      { name: '[::1] on another port', host: () => '[::1]:1' },
    ];

    it.each(foreignHosts)('refuses the sessions list for Host $name', async ({ host }) => {
      const { port } = await start();

      const answer = await send(port, { method: 'GET', path: '/api/sessions', host: host(port) });

      expect(refusal(answer)).toEqual({ status: 403, jsonErrorBody: true, leaks: [] });
    });

    it('leaves the settings file unchanged after a PUT with a foreign Host', async () => {
      const { port, homeDir } = await start();
      await send(port, { method: 'PUT', path: '/api/live/settings', host: `evil.example:${port}`, body: CHANGE });

      const saved = await savedFields(homeDir);

      expect(saved).toEqual(DEFAULT_FIELDS);
    });
  });

  describe('Origin check', () => {
    const foreignOrigins: { name: string; origin: (port: number) => string }[] = [
      { name: 'http://evil.example', origin: () => 'http://evil.example' },
      { name: 'null', origin: () => 'null' },
      { name: 'http://127.0.0.1 on another port', origin: () => 'http://127.0.0.1:1' },
      { name: "https://127.0.0.1 on the server's port", origin: (port) => `https://127.0.0.1:${port}` },
      { name: "http://127.0.0.2 on the server's port", origin: (port) => `http://127.0.0.2:${port}` },
      { name: "http://localhost.evil.example on the server's port", origin: (port) => `http://localhost.evil.example:${port}` },
      { name: "http://evil.example on the server's port", origin: (port) => `http://evil.example:${port}` },
    ];

    it.each(foreignOrigins)('refuses a PUT of the live settings with Origin $name', async ({ origin }) => {
      const { port } = await start();

      const answer = await send(port, { method: 'PUT', path: '/api/live/settings', host: `127.0.0.1:${port}`, origin: origin(port), body: CHANGE });

      expect(refusal(answer)).toEqual({ status: 403, jsonErrorBody: true, leaks: [] });
    });

    it('leaves the settings file unchanged after a PUT with Origin http://evil.example', async () => {
      const { port, homeDir } = await start();
      await send(port, { method: 'PUT', path: '/api/live/settings', host: `127.0.0.1:${port}`, origin: 'http://evil.example', body: CHANGE });

      const saved = await savedFields(homeDir);

      expect(saved).toEqual(DEFAULT_FIELDS);
    });

    it('refuses a hook POST with Origin http://evil.example', async () => {
      const { port } = await start();

      const answer = await send(port, {
        method: 'POST',
        path: '/api/hook',
        host: `127.0.0.1:${port}`,
        origin: 'http://evil.example',
        body: UNKNOWN_HOOK_EVENT,
      });

      expect(refusal(answer)).toEqual({ status: 403, jsonErrorBody: true, leaks: [] });
    });

    // Spec Failure 42 (as hookRoute.test.ts asserts): a hook event with an unknown session is answered 200 ok.
    const hookHosts: { name: string; host: (port: number) => string }[] = [
      { name: "127.0.0.1 on the server's port", host: (port) => `127.0.0.1:${port}` },
      { name: "localhost on the server's port", host: (port) => `localhost:${port}` },
    ];

    it.each(hookHosts)('answers a hook POST with no Origin as today for Host $name', async ({ host }) => {
      const { port } = await start();

      const answer = await send(port, { method: 'POST', path: '/api/hook', host: host(port), body: UNKNOWN_HOOK_EVENT });

      expect({ status: answer.status, body: answer.body }).toEqual({ status: 200, body: { ok: true } });
    });

    const ownOrigins: { name: string; origin: (port: number) => string }[] = [
      { name: "Origin http://127.0.0.1 on the server's port", origin: (port) => `http://127.0.0.1:${port}` },
      { name: "Origin http://localhost on the server's port", origin: (port) => `http://localhost:${port}` },
      { name: "Origin http://[::1] on the server's port", origin: (port) => `http://[::1]:${port}` },
    ];

    it.each(ownOrigins)('applies a PUT of the live settings with $name', async ({ origin }) => {
      const { port, homeDir } = await start();

      const answer = await send(port, { method: 'PUT', path: '/api/live/settings', host: `127.0.0.1:${port}`, origin: origin(port), body: CHANGE });

      expect({ status: answer.status, saved: await savedFields(homeDir) }).toEqual({ status: 200, saved: CHANGED_FIELDS });
    });

    it('applies a PUT of the live settings with no Origin', async () => {
      const { port, homeDir } = await start();

      const answer = await send(port, { method: 'PUT', path: '/api/live/settings', host: `127.0.0.1:${port}`, body: CHANGE });

      expect({ status: answer.status, saved: await savedFields(homeDir) }).toEqual({ status: 200, saved: CHANGED_FIELDS });
    });
  });
});

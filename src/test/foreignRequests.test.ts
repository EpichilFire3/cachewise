import { mkdir, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SessionsResponse } from '../server/app';
import { loadSettings, type LiveSettings } from '../server/liveSettings';
import { refuse, startServer, type Running } from '../server/start';
import { assistant, fixtureDirs, oneSession, removeTempDirs, T0, tempDir } from './jsonl';

// Ticket #16 (DNS rebinding): a request whose Host header is not 127.0.0.1, localhost or [::1] on the
// server's own port is refused with 403 and an empty JSON error body, on every route; a request with a
// method other than GET, HEAD and OPTIONS whose Origin is not the server's own origin is refused the same
// way. Requests with an allowed Host and no Origin, and same-origin requests, behave as today.
// Ruling 1: the refusal body is a JSON error body, an object that carries none of the tool's data (no
// session, settings or live data); its exact content is not asserted. Ruling 5: ports 1 and 4178 are
// never the bound port.
// Second Decision #16: a Host or Origin with no port means the default port, allowed only when the
// server's own port is 80 (a port-0 bind never is); host names compare without regard to case; a request
// with no Host header is refused with 403; a GET, HEAD or OPTIONS with a foreign Origin and an allowed
// Host is answered as today; the development command passes through the same check, refuse(request,
// port), which is driven directly where the running server cannot carry the case.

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
const DATA_MARKERS = ['msg_1', 'sessions', 'requestCount', 'settings', 'hookRoute', 'notifyOn', 'notifyBeforeMinutes'];

/** The status of a refusal, whether its body is a JSON error body (an object), and which data markers it leaks. */
function refusal(answer: Answer): { status: number; jsonErrorBody: boolean; leaks: string[] } {
  const body = answer.body;
  const jsonErrorBody = typeof body === 'object' && body !== null && !Array.isArray(body);
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status: answer.status, jsonErrorBody, leaks: DATA_MARKERS.filter((marker) => text.includes(marker)) };
}

type Fields = Pick<LiveSettings, 'hookRoute' | 'notifyOn' | 'notifyBeforeMinutes'>;

async function savedFields(homeDir: string): Promise<Fields> {
  const settings = await loadSettings(homeDir);
  return { hookRoute: settings.hookRoute, notifyOn: settings.notifyOn, notifyBeforeMinutes: settings.notifyBeforeMinutes };
}

/** Spec Behaviour 26 and 29 (as liveSettings.test.ts asserts): hook route off, notify off; ticket #27, Behaviour 1: M of 10. */
const DEFAULT_FIELDS: Fields = { hookRoute: false, notifyOn: false, notifyBeforeMinutes: 10 };

const CHANGE = JSON.stringify({ hookRoute: true, notifyOn: true, notifyBeforeMinutes: 3 });
const CHANGED_FIELDS: Fields = { hookRoute: true, notifyOn: true, notifyBeforeMinutes: 3 };

const UNKNOWN_HOOK_EVENT = '{"session_id":"no-such-session","hook_event_name":"Stop"}';

interface Built {
  method: string;
  path: string;
  /** The Host header; absent when undefined. */
  host?: string;
  origin?: string;
  body?: string;
}

/**
 * A fetch Request for refuse(request, port). Its URL names the same host as its Host header; with no Host
 * header the URL names 127.0.0.1:4178, so only the missing header can make the check refuse it.
 */
function built(call: Built): Request {
  const headers = new Headers();
  if (call.host !== undefined) headers.set('Host', call.host);
  if (call.origin !== undefined) headers.set('Origin', call.origin);
  if (call.body !== undefined) headers.set('Content-Type', 'application/json');
  return new Request(`http://${call.host ?? '127.0.0.1:4178'}${call.path}`, { method: call.method, headers, body: call.body });
}

/** What refuse decided: 'let through' for undefined, else the refusal's status, body kind and leaked data markers. */
async function verdict(response: Response | undefined): Promise<'let through' | ReturnType<typeof refusal>> {
  if (response === undefined) return 'let through';
  return refusal({ status: response.status, mediaType: '', body: parsed(await response.text()) });
}

const REFUSED = { status: 403, jsonErrorBody: true, leaks: [] };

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
        settings: { hookRoute: settings.hookRoute, notifyOn: settings.notifyOn, notifyBeforeMinutes: settings.notifyBeforeMinutes },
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

    // Second Decision #16 (1): no port means the default port, allowed only on a server bound to 80.
    const portlessHosts = ['127.0.0.1', 'localhost', '[::1]'];

    it.each(portlessHosts)('refuses the sessions list for Host %s with no port on a server not bound to 80', async (host) => {
      const { port } = await start();

      const answer = await send(port, { method: 'GET', path: '/api/sessions', host });

      expect({ port80: port === 80, refusal: refusal(answer) }).toEqual({ port80: false, refusal: REFUSED });
    });

    // Second Decision #16 (2): host names are compared without regard to case.
    const casedHosts = ['LOCALHOST', 'Localhost'];

    it.each(casedHosts)("answers the sessions list as today for Host %s on the server's port", async (name) => {
      const { port } = await start();

      const answer = await send(port, { method: 'GET', path: '/api/sessions', host: `${name}:${port}` });

      expect({ status: answer.status, requests: (answer.body as SessionsResponse).sessions.map((s) => s.requestCount) }).toEqual({
        status: 200,
        requests: [1],
      });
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

    // Second Decision #16 (1): an Origin with no port means the default port, allowed only on a server bound to 80.
    const portlessOrigins = ['http://127.0.0.1', 'http://localhost', 'http://[::1]'];

    it.each(portlessOrigins)('refuses a PUT of the live settings with Origin %s with no port on a server not bound to 80', async (origin) => {
      const { port } = await start();

      const answer = await send(port, { method: 'PUT', path: '/api/live/settings', host: `127.0.0.1:${port}`, origin, body: CHANGE });

      expect({ port80: port === 80, refusal: refusal(answer) }).toEqual({ port80: false, refusal: REFUSED });
    });

    // Second Decision #16 (2): host names are compared without regard to case.
    it("applies a PUT of the live settings with Origin http://LOCALHOST on the server's port", async () => {
      const { port, homeDir } = await start();

      const answer = await send(port, {
        method: 'PUT',
        path: '/api/live/settings',
        host: `127.0.0.1:${port}`,
        origin: `http://LOCALHOST:${port}`,
        body: CHANGE,
      });

      expect({ status: answer.status, saved: await savedFields(homeDir) }).toEqual({ status: 200, saved: CHANGED_FIELDS });
    });

    // Second Decision #16: a GET with a foreign Origin and an allowed Host is answered as today.
    it("answers a GET of the sessions list as today with Origin http://evil.example and Host 127.0.0.1 on the server's port", async () => {
      const { port } = await start();

      const answer = await send(port, { method: 'GET', path: '/api/sessions', host: `127.0.0.1:${port}`, origin: 'http://evil.example' });

      expect({ status: answer.status, requests: (answer.body as SessionsResponse).sessions.map((s) => s.requestCount) }).toEqual({
        status: 200,
        requests: [1],
      });
    });
  });

  // The check both commands pass through, driven directly: the running server cannot send a request with
  // no Host header over node:http 1.1, cannot be bound to 80 in a test, and the development command
  // (src/server/dev.ts, a script with no exports) cannot be started as a seam.
  describe('the shared check refuse(request, port)', () => {
    // Second Decision #16 (1): no port means the default port, allowed only when the server's own port is 80.
    it.each(['127.0.0.1', 'localhost'])('lets through Host %s with no port when the port is 80', async (host) => {
      const decided = await verdict(refuse(built({ method: 'GET', path: '/api/sessions', host }), 80));

      expect(decided).toBe('let through');
    });

    it('lets through a PUT with Host localhost and Origin http://localhost, no port, when the port is 80', async () => {
      const request = built({ method: 'PUT', path: '/api/live/settings', host: 'localhost', origin: 'http://localhost', body: CHANGE });

      const decided = await verdict(refuse(request, 80));

      expect(decided).toBe('let through');
    });

    it.each(['127.0.0.1', 'localhost'])('refuses Host %s with no port when the port is 4178', async (host) => {
      const decided = await verdict(refuse(built({ method: 'GET', path: '/api/sessions', host }), 4178));

      expect(decided).toEqual(REFUSED);
    });

    it('refuses a PUT with Host localhost and Origin http://localhost, no port, when the port is 4178', async () => {
      const request = built({ method: 'PUT', path: '/api/live/settings', host: 'localhost', origin: 'http://localhost', body: CHANGE });

      const decided = await verdict(refuse(request, 4178));

      expect(decided).toEqual(REFUSED);
    });

    it('refuses Host 127.0.0.1:4178 when the port is 80', async () => {
      const decided = await verdict(refuse(built({ method: 'GET', path: '/api/sessions', host: '127.0.0.1:4178' }), 80));

      expect(decided).toEqual(REFUSED);
    });

    // Second Decision #16 (3): a request with no Host header is refused with 403.
    it('refuses a request with no Host header', async () => {
      const decided = await verdict(refuse(built({ method: 'GET', path: '/api/sessions' }), 4178));

      expect(decided).toEqual(REFUSED);
    });

    // Second Decision #16: a GET, HEAD or OPTIONS with a foreign Origin and an allowed Host is answered as today.
    it.each(['HEAD', 'OPTIONS'])('lets through a %s with Origin http://evil.example and Host 127.0.0.1 on the port', async (method) => {
      const request = built({ method, path: '/api/sessions', host: '127.0.0.1:4178', origin: 'http://evil.example' });

      const decided = await verdict(refuse(request, 4178));

      expect(decided).toBe('let through');
    });

    // Second Decision #16: the API routes, the live event stream and the hook route, by one check both commands pass through.
    const commandRoutes: { route: string; method: string; path: string; body?: string }[] = [
      { route: 'the sessions list', method: 'GET', path: '/api/sessions' },
      { route: 'the live event stream', method: 'GET', path: '/api/live/events' },
      { route: 'a hook POST', method: 'POST', path: '/api/hook', body: UNKNOWN_HOOK_EVENT },
    ];

    it.each(commandRoutes)('refuses $route for Host evil.example on the port', async ({ method, path, body }) => {
      const decided = await verdict(refuse(built({ method, path, host: 'evil.example:4178', body }), 4178));

      expect(decided).toEqual(REFUSED);
    });

    it.each(commandRoutes)('lets through $route for Host 127.0.0.1 on the port with no Origin', async ({ method, path, body }) => {
      const decided = await verdict(refuse(built({ method, path, host: '127.0.0.1:4178', body }), 4178));

      expect(decided).toBe('let through');
    });

    it('refuses a hook POST with Origin http://evil.example and Host 127.0.0.1 on the port', async () => {
      const request = built({ method: 'POST', path: '/api/hook', host: '127.0.0.1:4178', origin: 'http://evil.example', body: UNKNOWN_HOOK_EVENT });

      const decided = await verdict(refuse(request, 4178));

      expect(decided).toEqual(REFUSED);
    });
  });
});

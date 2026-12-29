import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Hono } from 'hono';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { createApp } from './app';
import type { Config } from './config';
import { startLive, type Live } from './live';
import type { RunPowerShell } from './windowsNotify';

export interface Running {
  port: number;
  close: () => Promise<void>;
}

/** `runPowerShell` is the step that starts Windows PowerShell; with none, Windows notifications are unavailable and nothing is started. */
export async function buildApp(config: Config, runPowerShell?: RunPowerShell): Promise<{ app: Hono; live: Live }> {
  const live = await startLive(config, runPowerShell);
  return { app: createApp(live.history(), config.homeDir, live), live };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const OWN_NAME = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::(\d+))?$/i;

// A name with no port means the scheme's default, 80 for http, so a server on port 80 answers its own Host.
function namesServer(authority: string, port: number): boolean {
  const match = OWN_NAME.exec(authority);
  return match !== null && (match[1] ?? '80') === String(port);
}

/**
 * Refuses a request that does not name this server (DNS rebinding keeps the page's Host as its own
 * domain) or that changes state on behalf of another origin. Undefined lets the request through.
 * Both commands run it in front of the API routes; buildApp leaves it out because tests drive the app
 * with no bound port.
 */
export function refuse(request: Request, port: number): Response | undefined {
  const host = request.headers.get('host');
  const origin = request.headers.get('origin');
  const foreignHost = host === null || !namesServer(host, port);
  const foreignOrigin =
    origin !== null && !SAFE_METHODS.has(request.method) && !(origin.toLowerCase().startsWith('http://') && namesServer(origin.slice('http://'.length), port));
  return foreignHost || foreignOrigin ? Response.json({ error: 'forbidden' }, { status: 403 }) : undefined;
}

export async function startServer(config: Config, uiDir: string, runPowerShell?: RunPowerShell): Promise<Running> {
  const { app, live } = await buildApp(config, runPowerShell);
  // Absolute: a path relative to the working directory has none to be relative to when the interface is on another Windows drive.
  const root = resolve(uiDir);
  app.use('/*', serveStatic({ root }));
  app.get('*', serveStatic({ root, path: 'index.html' }));

  let port = config.port;
  return new Promise((resolveStart, rejectStart) => {
    // A port already in use is the caller's to report; the live watchers started above would keep the process running.
    const fail = (error: Error): void => {
      void live.close().then(() => rejectStart(error));
    };
    // Loopback only: transcripts are private work and nothing here authenticates.
    const server = serve({ fetch: (request, env) => refuse(request, port) ?? app.fetch(request, env), port: config.port, hostname: '127.0.0.1' }, (info: AddressInfo) => {
      server.off('error', fail);
      port = info.port;
      live.port = port;
      resolveStart({
        port,
        close: () =>
          new Promise((done, fail) => {
            const living = live.close();
            server.close((err) => void living.then(() => (err ? fail(err) : done())));
            // Open event streams would hold the server up for as long as a tab stays connected.
            if ('closeAllConnections' in server) server.closeAllConnections();
          }),
      });
    });
    server.once('error', fail);
  });
}

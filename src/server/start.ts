import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Hono } from 'hono';
import type { AddressInfo } from 'node:net';
import { relative, resolve } from 'node:path';
import { createApp } from './app';
import type { Config } from './config';
import { loadHistory } from './history';

export interface Running {
  port: number;
  close: () => Promise<void>;
}

export async function buildApp(config: Config): Promise<Hono> {
  const history = await loadHistory(config.logDir, config.homeDir);
  return createApp(history, config.homeDir);
}

export async function startServer(config: Config, uiDir: string): Promise<Running> {
  const app = await buildApp(config);
  // serveStatic roots are relative to the working directory.
  const root = relative(process.cwd(), resolve(uiDir)) || '.';
  app.use('/*', serveStatic({ root }));
  app.get('*', serveStatic({ root, path: 'index.html' }));

  return new Promise((resolveStart) => {
    // Loopback only: transcripts are private work and nothing here authenticates.
    const server = serve({ fetch: app.fetch, port: config.port, hostname: '127.0.0.1' }, (info: AddressInfo) => {
      resolveStart({
        port: info.port,
        close: () => new Promise((done, fail) => server.close((err) => (err ? fail(err) : done()))),
      });
    });
  });
}

import { getRequestListener } from '@hono/node-server';
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createServer as createVite } from 'vite';
import { readConfig } from './config';
import { runPowerShell } from './powershell';
import { buildApp, refuse } from './start';

// One port in development too: /api goes to Hono, everything else to Vite's reload middleware.
const config = readConfig();
const { app, live } = await buildApp(config, runPowerShell);
const vite = await createVite({ server: { middlewareMode: true }, appType: 'spa' });
// Only the Hono half is refused here: Vite's own middleware keeps its own checks.
const handleApi = getRequestListener((request, env) => refuse(request, (server.address() as AddressInfo).port) ?? app.fetch(request, env));

const server = createHttpServer((req, res) => {
  if (req.url?.startsWith('/api/')) void handleApi(req, res);
  else vite.middlewares(req, res);
});
server.listen(config.port, '127.0.0.1', () => {
  live.port = (server.address() as AddressInfo).port;
  console.log(`cachewise dev on http://127.0.0.1:${live.port} (logs: ${config.logDir})`);
});

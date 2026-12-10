import { getRequestListener } from '@hono/node-server';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createVite } from 'vite';
import { readConfig } from './config';
import { buildApp } from './start';

// One port in development too: /api goes to Hono, everything else to Vite's reload middleware.
const config = readConfig();
const { app } = await buildApp(config);
const vite = await createVite({ server: { middlewareMode: true }, appType: 'spa' });
const handleApi = getRequestListener(app.fetch);

const server = createHttpServer((req, res) => {
  if (req.url?.startsWith('/api/')) void handleApi(req, res);
  else vite.middlewares(req, res);
});
server.listen(config.port, '127.0.0.1', () => {
  console.log(`cachewise dev on http://127.0.0.1:${config.port} (logs: ${config.logDir})`);
});

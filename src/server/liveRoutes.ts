import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { hookSnippet, hookSnippetPowerShell } from '../core/live';
import type { Live, LiveSnapshot } from './live';
import { parsePatch } from './liveSettings';
import { createPlanUsage } from './planUsage';

export interface LiveResponse extends LiveSnapshot {
  /** The hook entries to paste into Claude Code's settings, pointing at the server's own address. */
  hookSnippet: string;
  /** The same hook entries for Claude Code on native Windows. */
  hookSnippetPowerShell: string;
}

export function liveRoutes(live: Live): Hono {
  const app = new Hono();
  const checkPlanUsage = createPlanUsage();

  app.get('/live', (c) => {
    const body: LiveResponse = { ...live.snapshot(), hookSnippet: hookSnippet(live.port), hookSnippetPowerShell: hookSnippetPowerShell(live.port) };
    return c.json(body);
  });

  app.get('/live/events', (c) =>
    streamSSE(c, async (stream) => {
      const closed = new Promise<void>((resolve) => stream.onAbort(resolve));
      const unsubscribe = live.subscribe((event) => {
        const data = JSON.stringify(event.type === 'live' ? event.snapshot : event.type === 'notify' ? event.notice : event.alert);
        void stream.writeSSE({ event: event.type, data }).catch(() => undefined);
      });
      await stream.writeSSE({ event: 'live', data: JSON.stringify(live.snapshot()) });
      await closed;
      unsubscribe();
    }),
  );

  app.put('/live/settings', async (c) => {
    const patch = parsePatch(await c.req.json().catch(() => null));
    return patch ? c.json(await live.updateSettings(patch)) : c.json({ error: 'not a settings change' }, 400);
  });

  // A press runs `claude` and the answer goes back to it alone: not in the live state, not to other tabs, not to disk.
  app.post('/live/plan-usage', async (c) => c.json(await checkPlanUsage()));

  app.get('/live/windows', async (c) => c.json(await live.windowsStatus()));

  app.post('/live/cancel', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const sessionId = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).sessionId : undefined;
    if (typeof sessionId !== 'string') return c.json({ error: 'no session id' }, 400);
    return (await live.cancel(sessionId)) ? c.json({ ok: true }) : c.json({ error: 'no pending notify for that session' }, 404);
  });

  // The tab's report of whether it showed the notification of a fired notify (Data flow, Notify fire 3).
  app.post('/live/notified', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (typeof body?.sessionId !== 'string' || typeof body.shown !== 'boolean') return c.json({ error: 'not a notice report' }, 400);
    await live.reportNotice(body.sessionId, body.shown);
    return c.json({ ok: true });
  });

  // The same report for a rewrite alert.
  app.post('/live/alerted', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (typeof body?.sessionId !== 'string' || typeof body.shown !== 'boolean') return c.json({ error: 'not an alert report' }, 400);
    live.reportAlert(body.sessionId, body.shown);
    return c.json({ ok: true });
  });

  // Claude Code waits on this command: every outcome, a malformed body and an unknown session included, is a success.
  app.post('/hook', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const sessionId = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).session_id : undefined;
    if (typeof sessionId === 'string') await live.hookEvent(sessionId).catch((error: unknown) => console.error('cachewise hook:', error));
    return c.json({ ok: true });
  });

  return app;
}

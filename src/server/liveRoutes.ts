import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { bodyLimit } from 'hono/body-limit';
import { SAFE_SESSION_ID } from '../core/continue';
import { hookSnippet, hookSnippetPowerShell, statusLineSnippet } from '../core/live';
import { isRecord, parseReport } from '../core/statusLine';
import type { Live, LiveSnapshot } from './live';
import { parsePatch } from './liveSettings';
import { createPlanUsage, demoPlanUsage } from './planUsage';

export interface LiveResponse extends LiveSnapshot {
  /** The hook entries to paste into Claude Code's settings, pointing at the server's own address. */
  hookSnippet: string;
  /** The same hook entries for Claude Code on native Windows. */
  hookSnippetPowerShell: string;
  /** The status line entry to paste into Claude Code's settings. */
  statusLineSnippet: string;
}

/** Both snippet routes take a few hundred bytes; anything past this is refused before it is read (Failure 46). */
const MAX_BODY_BYTES = 16 * 1024;
const limitBody = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: 'body too large' }, 413) });

/** The usable session id of a snippet's post, or null: missing, not a string, or outside the alphabet. */
const sessionIdOf = (id: unknown): string | null => (typeof id === 'string' && SAFE_SESSION_ID.test(id) ? id : null);

export function liveRoutes(live: Live): Hono {
  const app = new Hono();
  const checkPlanUsage = live.demo ? demoPlanUsage : createPlanUsage();

  app.get('/live', (c) => {
    const body: LiveResponse = { ...live.snapshot(), hookSnippet: hookSnippet(live.port), hookSnippetPowerShell: hookSnippetPowerShell(live.port), statusLineSnippet: statusLineSnippet(live.port) };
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
  app.post('/hook', limitBody, async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const sessionId = isRecord(body) ? sessionIdOf(body.session_id) : null;
    if (sessionId !== null) await live.hookEvent(sessionId).catch((error: unknown) => console.error('cachewise hook:', error));
    return c.json({ ok: true });
  });

  // The status line snippet's post, answered the same way for the same reason; pasting the snippet is the opt-in, so no setting guards it.
  app.post('/statusline', limitBody, async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    if (isRecord(body)) {
      const sessionId = sessionIdOf(body.session_id);
      if (sessionId !== null) live.statusLineEvent(sessionId, parseReport(body.prompt_cache, Date.now()));
    }
    return c.json({ ok: true });
  });

  return app;
}

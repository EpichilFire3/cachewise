import { QueryClient, QueryClientProvider, type QueryKey } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { vi } from 'vitest';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Sessions } from '../ui/screens/Sessions';
import { detailPath, getJson, type Loaded } from './jsonl';

// Screens rendered to markup with their React Query keys seeded, as liveScreens.test.ts does, and the
// clock pinned. Each caller restores real timers in its own afterEach.

/** Hover texts: SVG <title> elements and title attributes. */
export function hovers(markup: string): string[] {
  const elements = [...markup.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/g)].map((m) => m[1] ?? '');
  const attributes = [...markup.matchAll(/\stitle="([^"]*)"/g)].map((m) => m[1] ?? '');
  return [...elements, ...attributes];
}

export function renderSeeded(data: [QueryKey, unknown][], screen: ReactElement, now: number): string {
  const client = new QueryClient();
  for (const [key, value] of data) client.setQueryData(key, value);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, screen));
}

/** The Sessions screen over what GET /api/sessions serves for the loaded fixture. */
export async function sessionsMarkup(loaded: Loaded, now: number): Promise<string> {
  const sessions = await getJson<SessionsResponse>(loaded.app, '/api/sessions');
  return renderSeeded([[['sessions'], sessions]], createElement(Sessions, { onOpen: () => undefined }), now);
}

/** The Session detail screen over what GET /api/sessions and GET /api/sessions/:id serve. */
export async function detailMarkup(loaded: Loaded, id: string, now: number): Promise<string> {
  const sessions = await getJson<SessionsResponse>(loaded.app, '/api/sessions');
  const detail = await getJson<SessionDetailResponse>(loaded.app, detailPath(id));
  return renderSeeded(
    [
      [['sessions'], sessions],
      [['sessions', id], detail],
    ],
    createElement(SessionDetail, { id, onBack: () => undefined }),
    now,
  );
}

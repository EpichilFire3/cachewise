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

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'", '&#39;': "'" };

/**
 * The text of markup: tags read as spaces, entities decoded, whitespace collapsed and trimmed. It differs
 * from liveFixtures.ts textOf in keeping the letter case, which its callers need: they look for texts
 * whose case is part of what is checked (replayScreen.test.ts's upper-case tips) and compare a popover's
 * text with the page's text unchanged. textOf lower-cases and decodes every entity here but the double quote.
 */
export function textIn(markup: string): string {
  return markup
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#x27|#39);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Popover texts (Behaviour 16): the text inside each element carrying the `popover` attribute, in document
 * order, where Regular puts a figure's working, a full path and a long explanation. A trigger's
 * `popovertarget` attribute is not a popover.
 */
export function popovers(markup: string): string[] {
  return popoverSpans(markup).map((span) => textIn(markup.slice(span.innerFrom, span.innerTo)));
}

/** The markup with every popover element, its content and its tags, taken out: what a reader sees before any popover opens. */
export function withoutPopovers(markup: string): string {
  let out = '';
  let at = 0;
  for (const span of popoverSpans(markup)) {
    if (span.from < at) continue;
    out += markup.slice(at, span.from);
    at = span.to;
  }
  return out + markup.slice(at);
}

/** Where each popover element sits in the markup: its start, its inner start and end, and the end of its closing tag. */
function popoverSpans(markup: string): { from: number; innerFrom: number; innerTo: number; to: number }[] {
  const spans: { from: number; innerFrom: number; innerTo: number; to: number }[] = [];
  for (const open of markup.matchAll(/<([a-zA-Z][\w-]*)\b[^>]*\spopover(?=[\s=>/])[^>]*>/g)) {
    const tag = open[1] ?? '';
    const from = open.index ?? 0;
    const innerFrom = from + open[0].length;
    const tags = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'g');
    tags.lastIndex = innerFrom;
    let depth = 1;
    let innerTo = markup.length;
    let to = markup.length;
    for (let next = tags.exec(markup); next !== null; next = tags.exec(markup)) {
      depth += next[1] === '/' ? -1 : 1;
      if (depth === 0) {
        innerTo = next.index;
        to = tags.lastIndex;
        break;
      }
    }
    spans.push({ from, innerFrom, innerTo, to });
  }
  return spans;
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
    createElement(SessionDetail, { id }),
    now,
  );
}

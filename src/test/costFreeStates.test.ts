import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionsResponse } from '../server/app';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Sessions } from '../ui/screens/Sessions';
import { SESSION_ID } from './liveFixtures';
import { renderSeeded } from './screens';
import { said } from './statementText';
import { NOW, sessionsResponse } from './themeScreens';

// Spec e2-tokens-first Failure 29: loading, empty and error states show no cost. A cost is a dollar figure or
// a token count. A loading screen has a paragraph of role status (emptyAndLoadingStates.test.ts).

afterEach(() => {
  vi.useRealTimers();
});

const LOADING = /<p\b[^>]*\srole="status"[^>]*>/;
const COST = /\$\d|\d tokens/;

const SCREENS: { name: string; key: string[]; screen: () => ReactElement }[] = [
  { name: 'Sessions', key: ['sessions'], screen: () => createElement(Sessions, { onOpen: () => undefined }) },
  { name: 'Session detail', key: ['sessions', SESSION_ID], screen: () => createElement(SessionDetail, { id: SESSION_ID }) },
];

/** The screen after its own query failed with no answer; the session list is loaded unless it is the one that failed. */
async function failedMarkup(key: string[], screen: ReactElement): Promise<string> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
  client.setQueryData(['sessions'], sessionsResponse());
  client.removeQueries({ queryKey: key, exact: true });
  await client.prefetchQuery({ queryKey: key, queryFn: () => Promise.reject(new Error('no answer')) });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, screen));
}

describe('states with no data', () => {
  it.each(SCREENS)('shows no cost while $name is loading', ({ screen }) => {
    const markup = renderSeeded([], screen(), NOW);

    expect({ loading: LOADING.test(markup), cost: COST.test(said(markup)) }).toEqual({ loading: true, cost: false });
  });

  it.each(SCREENS)('shows no cost when $name failed to load', async ({ key, screen }) => {
    const markup = await failedMarkup(key, screen());

    expect({ drawn: said(markup).length > 0, loading: LOADING.test(markup), cost: COST.test(said(markup)) }).toEqual({ drawn: true, loading: false, cost: false });
  });

  it('shows no cost when the log folder holds no session', () => {
    const empty: SessionsResponse = { ...sessionsResponse(), sessions: [] };

    const text = said(renderSeeded([[['sessions'], empty]], createElement(Sessions, { onOpen: () => undefined }), NOW));

    expect({ empty: text.includes('no sessions in the log folder yet.'), cost: COST.test(text) }).toEqual({ empty: true, cost: false });
  });
});

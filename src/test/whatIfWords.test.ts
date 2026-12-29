import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Replay } from '../ui/screens/Replay';
import { OPTION_NAMES } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said, tableHeaded } from './statementText';
import { replayed, responseOf, unpricedWrites } from './verdictFixtures';

// What-if's words when it has no answer or no price: spec ui-declutter-and-cache-actions Behaviour 97. Text is lower case
// (statementText.ts).

afterEach(() => {
  vi.useRealTimers();
});

/** The screen after its request failed with a reason. */
async function failed(): Promise<string> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
  await client.prefetchQuery({ queryKey: ['replay'], queryFn: () => Promise.reject(new Error('no answer')) });
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Replay)));
}

describe('What-if without an answer', () => {
  const states: { state: string; markup: () => Promise<string> }[] = [
    { state: 'while it loads', markup: () => Promise.resolve(renderSeeded([], createElement(Replay), NOW)) },
    { state: 'after its answer failed to load', markup: failed },
  ];

  // The screen's own title is left out, so the name is read in the text of the state.
  it.each(states)('names the screen What-if and not Replay $state', async ({ markup }) => {
    const text = said((await markup()).replace(/<h1\b[\s\S]*?<\/h1>/g, ''));

    expect({ text, named: text.includes('what-if'), old: text.includes('replay') }).toEqual({ text, named: true, old: false });
  });
});

describe('an option with no price', () => {
  it('reads no price under vs you for an option with no price', () => {
    const { headings, rows } = tableHeaded(renderSeeded([[['replay'], responseOf(replayed(unpricedWrites()))]], createElement(Replay), NOW), /^vs you$/);

    const cells = Object.values(OPTION_NAMES).map((name) => rows.find((row) => (row[0] ?? '').startsWith(name))?.[headings.indexOf('vs you')]);
    expect(cells).toEqual(['no price', 'no price', 'no price']);
  });
});

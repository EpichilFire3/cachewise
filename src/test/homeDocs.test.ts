import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Guide } from '../ui/screens/Guide';
import { replayOf } from './homeRig';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { readRepoFile } from './theme';

// Spec e3-landing-and-setup Behaviour 35 and 36: the Guide, the design document, the architecture document and the
// glossary describe Home, the week and its terms. The README is in conceptDocs.test.ts. The markers are names,
// addresses and terms the spec gives, so the wording around them is the writer's.

afterEach(() => {
  vi.useRealTimers();
});

describe('the Guide', () => {
  it('starts a first visit at Home', () => {
    const markup = renderSeeded([[['replay'], replayOf()]], createElement(Guide, {}), NOW);
    const headings = [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ text: said(m[2] ?? ''), from: m.index ?? 0, to: (m.index ?? 0) + m[0].length }));
    const at = headings.findIndex((h) => h.text.includes('a first visit'));

    const section = said(markup.slice(headings[at]?.to ?? markup.length, headings[at + 1]?.from ?? markup.length));

    expect(/\b(?:home|live|sessions|replay|settings)\b/.exec(section)?.[0]).toBe('home');
  });
});

describe('the design document', () => {
  it('has a table row for Home at #/', () => {
    const rows = readRepoFile('../../docs/DESIGN.md')
      .split('\n')
      .filter((line) => line.trim().startsWith('|'));

    expect(rows.filter((row) => /\bHome\b/.test(row) && /#\/(?![\w-])/.test(row))).not.toEqual([]);
  });
});

describe('the architecture document', () => {
  const parts: { part: string; marker: RegExp }[] = [
    { part: 'Home', marker: /\bHome\.tsx\b|\bscreens\/Home\b|\bHome\b/ },
    { part: 'the week summary', marker: /\bweek\.ts\b|\bcore\/week\b/ },
    { part: 'the week route', marker: /\/api\/week\b/ },
  ];

  it.each(parts)('names $part', ({ marker }) => {
    expect(readRepoFile('../../docs/ARCHITECTURE.md')).toMatch(marker);
  });
});

describe('the glossary', () => {
  const terms: { term: string }[] = [{ term: 'Return' }, { term: 'Cold return' }, { term: 'Read from scratch' }];

  // An entry is a line that opens with the term, as conceptDocs.test.ts reads one.
  it.each(terms)('has an entry for $term', ({ term }) => {
    expect(readRepoFile('../../docs/CONTEXT.md')).toMatch(new RegExp(`^[#|*\\s-]*${term}(?:\\.?\\*\\*|\\s*[:|(]|\\s+-|\\s*$)`, 'im'));
  });
});

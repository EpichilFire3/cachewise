import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Guide } from '../ui/screens/Guide';
import { headings, replayOf } from './homeRig';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { readRepoFile } from './theme';

// Spec e6-live-card Behaviour 31 (ticket #81): the Guide's section on reading a Live card and its glossary, and the
// project glossary's new entries. The markers are the names the spec gives; the wording around them is the writer's.
// That the section names each part is in guideScreen.test.ts, the "Read from scratch" entry in homeDocs.test.ts, the
// Guide's glossary entry for Just went cold and the three documents in justColdDocs.test.ts.

afterEach(() => {
  vi.useRealTimers();
});

/** The Guide's text, lower case, from the heading that names `from` to the one that names `to`. */
function guideSection(from: string, to: string): string {
  const markup = renderSeeded([[['replay'], replayOf()]], createElement(Guide, {}), NOW);
  const all = headings(markup);
  const start = all.find((h) => h.text.includes(from))?.from ?? markup.length;
  const end = all.find((h) => h.from > start && h.text.includes(to))?.from ?? markup.length;
  return said(markup.slice(start, end));
}

describe('the Guide', () => {
  // "from top to bottom": each part is looked for after the one before it.
  // Spec Behaviour 31: the sentence and its source, the meter and countdown, the fuse, the details, Just went cold.
  it('follows the card from the sentence to the details', () => {
    let rest = guideSection('reading a live card', 'why some costs are ranges');

    const missing = ['sentence', 'meter', 'countdown', 'fuse', 'details', 'just went cold'].filter((part) => {
      const at = rest.indexOf(part);
      if (at >= 0) rest = rest.slice(at + part.length);
      return at < 0;
    });

    expect(missing).toEqual([]);
  });

  it('no longer names the calculator only badge', () => {
    expect(guideSection('using cachewise', 'how it works')).not.toContain('calculator only');
  });

  const terms: { what: string; marker: RegExp }[] = [
    { what: 'says of Read from scratch that Live uses it', marker: /\bread from scratch\b.{0,400}\blive\b/ },
    { what: 'has an entry for Just went cold', marker: /\bjust went cold\b/ },
  ];

  it.each(terms)('$what in its glossary', ({ marker }) => {
    expect(guideSection('glossary', 'how it works')).toMatch(marker);
  });
});

describe('the project glossary', () => {
  // An entry is a line that opens with the term, as homeDocs.test.ts reads one.
  it.each([{ term: 'Just went cold' }, { term: 'Fuse' }])('has an entry for $term', ({ term }) => {
    expect(readRepoFile('../../docs/CONTEXT.md')).toMatch(new RegExp(`^[#|*\\s-]*${term}(?:\\.?\\*\\*|\\s*[:|(]|\\s+-|\\s*$)`, 'im'));
  });
});

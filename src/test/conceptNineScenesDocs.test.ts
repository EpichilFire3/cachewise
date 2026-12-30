import { describe, expect, it } from 'vitest';
import { readRepoFile } from './theme';

// Ticket #109, Behaviour 13: the four documents say the concept has nine scenes, the design document lists the three new
// scene addresses, and the glossary defines the three new terms. The documents are read as text; the wording around the
// markers is the writer's.

/** A document on one line, without the marks of emphasis and code. */
const plain = (path: string): string => readRepoFile(path).replace(/[*_`]/g, '').replace(/\s+/g, ' ');

/** The number with "scenes" at most two words after it; "six screens and nine scenes" counts nine. */
const countOf = (number: string): RegExp => new RegExp(`\\b(?:${number})(?: (?!screens)[\\w-]+){0,2}[ -]scenes?\\b`, 'i');

describe('the number of concept scenes', () => {
  const documents: { name: string; path: string }[] = [
    { name: 'README', path: '../../README.md' },
    { name: 'design document', path: '../../docs/DESIGN.md' },
    { name: 'architecture document', path: '../../docs/ARCHITECTURE.md' },
    { name: 'glossary', path: '../../docs/CONTEXT.md' },
  ];

  it.each(documents)('says nine scenes and not six: $name', ({ path }) => {
    const text = plain(path);

    expect({ nine: countOf('nine').test(text), six: countOf('six|6').exec(text)?.[0] ?? null }).toEqual({ nine: true, six: null });
  });
});

describe('the design document', () => {
  /** The paragraphs and tables that name the concept's address. */
  const about = readRepoFile('../../docs/DESIGN.md')
    .split(/\n\s*\n/)
    .filter((block) => block.includes('#/concept'))
    .join('\n');

  it.each([{ address: 'thinner' }, { address: 'break-preview' }, { address: 'cache-budget' }])('lists the scene address $address', ({ address }) => {
    expect(about).toMatch(new RegExp(`(?<![\\w-])${address}(?![\\w-])`));
  });
});

describe('the glossary', () => {
  const glossary = readRepoFile('../../docs/CONTEXT.md');

  // An entry is a line that opens with the term, as conceptDocs.test.ts reads one.
  it.each([{ term: 'Thin copy' }, { term: 'Break preview' }, { term: 'Cache budget' }])('has an entry for $term', ({ term }) => {
    expect(glossary).toMatch(new RegExp(`^[#|*\\s-]*${term}(?:\\.?\\*\\*|\\s*[:|(]|\\s+-|\\s*$)`, 'im'));
  });
});

import { describe, expect, it } from 'vitest';
import { readRepoFile } from './theme';

// Spec e4 Behaviour 36: the glossary's four new entries, and the design and architecture documents on the
// ranked bars. The documents are the software under test, read as text; the markers are the spec's own terms.

const glossary = readRepoFile('../../docs/CONTEXT.md');

describe('the glossary', () => {
  // An entry is a line that opens with the term, as conceptDocs.test.ts reads one.
  it.each([{ term: 'Break' }, { term: 'Cold return' }, { term: 'Verdict' }, { term: 'Tie' }])('has an entry for $term', ({ term }) => {
    expect(glossary).toMatch(new RegExp(`^[#|*\\s-]*${term}(?:\\.?\\*\\*|\\s*[:|(]|\\s+-|\\s*$)`, 'im'));
  });
});

describe('the documents that describe the Replay charts', () => {
  const documents = [
    { name: 'design document', path: '../../docs/DESIGN.md' },
    { name: 'architecture document', path: '../../docs/ARCHITECTURE.md' },
  ];

  it.each(documents)('name the ranked bars in the $name', ({ path }) => {
    expect(readRepoFile(path).replace(/\s+/g, ' ')).toMatch(/\branked\b[^.|]*\bbars?\b/i);
  });
});

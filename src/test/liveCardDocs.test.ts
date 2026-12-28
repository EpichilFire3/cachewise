import { describe, expect, it } from 'vitest';
import { readRepoFile } from './theme';

// Spec e6-live-card Behaviour 31 (ticket #81): the project glossary's new entries. The three documents are in
// justColdDocs.test.ts. The Guide's section on reading a Live card is gone (spec ui-declutter-and-cache-actions
// Behaviour 69).

describe('the project glossary', () => {
  // An entry is a line that opens with the term, as homeDocs.test.ts reads one.
  it.each([{ term: 'Just went cold' }, { term: 'Fuse' }])('has an entry for $term', ({ term }) => {
    expect(readRepoFile('../../docs/CONTEXT.md')).toMatch(new RegExp(`^[#|*\\s-]*${term}(?:\\.?\\*\\*|\\s*[:|(]|\\s+-|\\s*$)`, 'im'));
  });
});

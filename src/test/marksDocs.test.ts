import { describe, expect, it } from 'vitest';
import { readRepoFile } from './theme';

// Ticket #76, the rest of spec e5-continue-screen Behaviour 31 after continueDocs.test.ts: the marks file in the
// README and the architecture document, and the shelf in the design document's row for Continue. The documents are
// the software under test; the markers are the file's name and the spec's names for the shelf.

const readme = readRepoFile('../../README.md');
const architecture = readRepoFile('../../docs/ARCHITECTURE.md');
const design = readRepoFile('../../docs/DESIGN.md');

describe('the marks file in the documents', () => {
  // A list of the home folder's files is a block of lines naming both files that no other folder holds.
  it("names marks.json in every README list of the home folder's files", () => {
    const lists = readme.split(/\n[ \t]*\n/).filter((block) => block.includes('parse-cache.json') && block.includes('hook-log.jsonl'));

    expect({ found: lists.length > 0, without: lists.filter((block) => !block.includes('marks.json')) }).toEqual({ found: true, without: [] });
  });

  it('names marks.json in the architecture document', () => {
    expect(architecture).toContain('marks.json');
  });
});

describe('the design document', () => {
  it('names the Stale shelf in the Screens row of Continue', () => {
    const rows = design.split('\n').filter((line) => line.trim().startsWith('|') && (line.split('|')[1] ?? '').includes('/#/continue'));

    expect(rows).toContainEqual(expect.stringMatching(/\b(?:stale|shelf)\b/i));
  });
});

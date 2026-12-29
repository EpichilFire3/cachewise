import { describe, expect, it } from 'vitest';
import { readRepoFile } from './theme';

// Ticket #76, the rest of spec e5-continue-screen Behaviour 31 after continueDocs.test.ts: the marks file in the
// README and the architecture document, and the chips in the design document's row for Continue. The documents are
// the software under test; the markers are the file's name and the spec's names for the chips.

const readme = readRepoFile('../../README.md');
const architecture = readRepoFile('../../docs/ARCHITECTURE.md');
const design = readRepoFile('../../docs/DESIGN.md');

describe('the marks file in the documents', () => {
  // A list of the home folder's files is a block of lines that names the parse cache and the hook log in the README's
  // own words; each such list must name the marks file, as "marks file" or marks.json.
  it('names the marks file in every README list of the home folder files (parse cache and hook log)', () => {
    const lists = readme.split(/\n[ \t]*\n/).filter((block) => /parse cache/i.test(block) && /hook log/i.test(block));

    expect({ found: lists.length > 0, without: lists.filter((block) => !/marks file|marks\.json/i.test(block)) }).toEqual({ found: true, without: [] });
  });

  it('names marks.json in the architecture document', () => {
    expect(architecture).toContain('marks.json');
  });
});

describe('the design document', () => {
  // Spec L1 Behaviour 46: the chips "Idle <n>" and "Archived <n>" stand where the shelf stood.
  it('names the Idle and Archived chips in the Screens row of Continue', () => {
    const rows = design.split('\n').filter((line) => line.trim().startsWith('|') && (line.split('|')[1] ?? '').includes('/#/continue'));

    expect(rows).toContainEqual(expect.stringMatching(/(?=.*\bidle\b)(?=.*\barchived\b)/i));
  });
});

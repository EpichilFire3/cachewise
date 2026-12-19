import { describe, expect, it } from 'vitest';
import { readRepoFile } from './theme';

// Spec e7-concept-walkthrough Behaviour 25 (the design document's screen table), 26 (the README) and 27 (the
// architecture document and the glossary). The documents are the software under test, read as text; the
// markers are the names, states and addresses the spec gives, so the wording around them is the writer's.

const readme = readRepoFile('../../README.md');
const design = readRepoFile('../../docs/DESIGN.md');
const architecture = readRepoFile('../../docs/ARCHITECTURE.md');
const glossary = readRepoFile('../../docs/CONTEXT.md');

describe('the design document', () => {
  it('has a table row for the walkthrough, with its address and the state of every beat', () => {
    const rows = design.split('\n').filter((line) => line.trim().startsWith('|') && line.includes('#/concept'));
    const states = ['default', 'walk-away', 'quicksave', 'hibernate', 'hours-pass', 'continue', 'restore', 'fork'];

    const missing = rows.map((row) => states.filter((state) => !new RegExp(`(?<![\\w-])${state}(?![\\w-])`).test(row)));

    expect(missing).toContainEqual([]);
  });
});

describe('the README', () => {
  /** The text under the heading "Where this is going", up to the next heading, on one line. */
  const section = (/^#{1,6}[ \t]+Where this is going[ \t]*\n([\s\S]*?)(?=^#{1,6}[ \t]|(?![\s\S]))/m.exec(readme)?.[1] ?? '').replace(/\s+/g, ' ').trim();

  it('has a section Where this is going of one to four sentences', () => {
    const count = section.split(/(?<=[.!?])\s+/).filter((sentence) => sentence !== '').length;

    expect({ count, inBounds: count >= 1 && count <= 4 }).toMatchObject({ inBounds: true });
  });

  const facts: { fact: string; marker: RegExp }[] = [
    { fact: 'the screen is a simulation', marker: /simulat/i },
    { fact: 'nothing is saved or restored', marker: /\b(?:nothing|no|not|never)\b[^.]*\bsave[sd]?\b[^.]*\brestore[sd]?\b/i },
    { fact: 'where to open it', marker: /#\/concept|\bGuide\b/ },
  ];

  it.each(facts)('says $fact in that section', ({ marker }) => {
    expect(section).toMatch(marker);
  });

  // LPS-01 spec item 36: the README says the interface has six screens and describes Home first.
  it('says the interface has six screens and describes Home before Live', () => {
    // The description of the screens is what follows the sentence that says there are six; an earlier picture
    // alt text and caption may name the Live screen.
    const described = readme.slice(Math.max(0, readme.search(/\bsix\s+screens\b/i)));
    const home = described.search(/\bHome\b/);
    const live = described.search(/\bLive\b/);

    expect({ six: /\bsix\s+screens\b/i.test(readme), five: /\bfive\s+screens\b/i.test(readme), homeFirst: home >= 0 && (live < 0 || home < live) }).toEqual({
      six: true,
      five: false,
      homeFirst: true,
    });
  });
});

describe('the architecture document', () => {
  const parts: { part: string; marker: RegExp }[] = [
    { part: "the story's data", marker: /\bconcept\.ts\b|\bcore\/concept\b/ },
    { part: 'the screen', marker: /\bConcept\.tsx\b|\bscreens\/Concept\b|\bconcept walkthrough\b/i },
  ];

  it.each(parts)('names $part', ({ marker }) => {
    expect(architecture).toMatch(marker);
  });
});

describe('the glossary', () => {
  const terms: { term: string }[] = [{ term: 'Save' }, { term: 'Hibernate' }, { term: 'Fork from a save' }, { term: 'Concept walkthrough' }, { term: 'Beat' }];

  // An entry is a line that opens with the term, as a heading, in bold, in a list or in a table.
  it.each(terms)('has an entry for $term', ({ term }) => {
    expect(glossary).toMatch(new RegExp(`^[#|*\\s-]*${term}(?:\\.?\\*\\*|\\s*[:|(]|\\s+-|\\s*$)`, 'im'));
  });
});

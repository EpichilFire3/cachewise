import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHistory } from '../core/replay';
import type { ReplayResponse } from '../server/app';
import { Guide } from '../ui/screens/Guide';
import { T0 } from './jsonl';
import { PREFIX, PRICES, req, session } from './replayFixtures';
import { renderSeeded, textIn } from './screens';
import { NOW } from './shellFixtures';
import { readRepoFile } from './theme';

// Ticket #75, spec e5-continue-screen Behaviour 31, all but the marks file: the design document's Screens and Audit
// exceptions tables, the README, the architecture document and the Guide name Continue and All sessions, and the
// glossary gains its six entries. The documents are the software under test, read as text; the markers are the
// names the spec gives. conceptDocs.test.ts holds the README to its five screens.

afterEach(() => {
  vi.useRealTimers();
});

const design = readRepoFile('../../docs/DESIGN.md');
const readme = readRepoFile('../../README.md');
const architecture = readRepoFile('../../docs/ARCHITECTURE.md');
const glossary = readRepoFile('../../docs/CONTEXT.md');

const tableRows = (text: string): string[] => text.split('\n').filter((line) => line.trim().startsWith('|'));

const SCREENS: { name: string; marker: RegExp }[] = [
  { name: 'Continue', marker: /\bContinue\b/ },
  { name: 'All sessions', marker: /\bAll sessions\b/ },
];

describe('the design document', () => {
  const rows: { name: string; marker: RegExp }[] = [
    { name: 'Continue with its address', marker: /^(?=.*\bContinue\b)(?=.*#\/continue)/ },
    { name: 'All sessions with its address', marker: /^(?=.*\bAll sessions\b)(?=.*#\/sessions)/ },
  ];

  it.each(rows)('has a table row for $name', ({ marker }) => {
    expect(tableRows(design)).toContainEqual(expect.stringMatching(marker));
  });

  // Ledger Ruling R5: the item does not say which exception belongs to which screen.
  it('names Continue or All sessions in a table row under Audit exceptions', () => {
    const section = /^#{1,6}[ \t]+[^\n]*Audit exceptions[^\n]*\n([\s\S]*?)(?=^#{1,6}[ \t]|(?![\s\S]))/im.exec(design)?.[1] ?? '';

    expect(tableRows(section)).toContainEqual(expect.stringMatching(/\bContinue\b|\bAll sessions\b/));
  });
});

describe.each([
  { document: 'the README', text: readme },
  { document: 'the architecture document', text: architecture },
])('$document', ({ text }) => {
  it.each(SCREENS)('names $name', ({ marker }) => {
    expect(text).toMatch(marker);
  });
});

describe('the Guide', () => {
  function guideText(): string {
    const replay: ReplayResponse = {
      logDir: '/logs',
      found: true,
      replay: replayHistory([session([req('msg_1', T0, { write1h: PREFIX })])], PRICES),
      hook: { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } },
    };
    return textIn(renderSeeded([[['replay'], replay]], createElement(Guide, {}), NOW));
  }

  it.each(SCREENS)('names $name', ({ marker }) => {
    expect(guideText()).toMatch(marker);
  });
});

describe('the glossary', () => {
  const terms: { term: string }[] = [{ term: 'Wake cost' }, { term: 'Resume command' }, { term: 'Mark' }, { term: 'Pin' }, { term: 'Drop' }, { term: 'Stale' }];

  // An entry is a line that opens with the term as a heading, in bold, in a list or in a table.
  it.each(terms)('has an entry for $term', ({ term }) => {
    expect(glossary).toMatch(new RegExp(`^\\s*[#|*-][#|*\\s-]*${term}\\b`, 'im'));
  });
});

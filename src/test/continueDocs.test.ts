import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHistory } from '../core/replay';
import type { ReplayResponse } from '../server/app';
import { Guide } from '../ui/screens/Guide';
import { T0 } from './jsonl';
import { PREFIX, PRICES, req, session } from './replayFixtures';
import { renderSeeded, textIn } from './screens';
import { served } from './servedReplay';
import { NOW } from './shellFixtures';
import { readRepoFile } from './theme';

// Ticket #75, spec e5-continue-screen Behaviour 31, all but the marks file: the design document's Screens and Audit
// exceptions tables, the README and the architecture document name Continue and All sessions, the Guide names Continue, and the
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

// The text under the first heading that names `title`, up to the next heading of the same or a higher level.
const sectionOf = (text: string, title: RegExp): string => {
  const lines = text.split('\n');
  const levelOf = (line: string): number => /^(#{1,6})[ \t]+/.exec(line)?.[1]?.length ?? 0;
  const start = lines.findIndex((line) => levelOf(line) > 0 && title.test(line));
  if (start < 0) return '';
  const [heading, ...following] = lines.slice(start);
  if (heading === undefined) return '';
  const level = levelOf(heading);
  const body: string[] = [];
  for (const line of following) {
    const next = levelOf(line);
    if (next > 0 && next <= level) break;
    body.push(line);
  }
  return body.join('\n');
};

// The cells of a table row, without the backticks around a code span.
const cellsOf = (row: string): string[] =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim().replace(/`/g, '').trim());

const SCREENS: { name: string; marker: RegExp }[] = [
  { name: 'Continue', marker: /\bContinue\b/ },
  { name: 'All sessions', marker: /\bAll sessions\b/ },
];

describe('the design document', () => {
  const rows: { name: string; marker: RegExp }[] = [
    { name: 'All sessions with its address', marker: /^(?=.*\bAll sessions\b)(?=.*#\/sessions)/ },
  ];

  it.each(rows)('has a table row for $name', ({ marker }) => {
    expect(tableRows(design)).toContainEqual(expect.stringMatching(marker));
  });

  // The Screens table is "Route | Purpose | States | How each state is reached": the row is found by its route cell.
  it('has a table row for Continue with its address', () => {
    const rowsOfScreens = tableRows(sectionOf(design, /\bScreens\b/i)).map(cellsOf);
    const row = rowsOfScreens.find((cells) => cells[0]?.includes('/#/continue'));

    expect(row).toBeDefined();
    expect(row?.[1] ?? '').not.toBe('');
  });

  // Ledger Ruling R5: the item does not say which exception belongs to which screen. The Audit exceptions table is
  // "Selector | Check | Reason" and names a screen by its route in the Selector cell; /#/sessions/<id> is the session page.
  it('names Continue or All sessions in a table row under Audit exceptions', () => {
    const selectors = tableRows(sectionOf(design, /\bAudit exceptions\b/i)).map((row) => cellsOf(row)[0] ?? '');

    expect(selectors.some((selector) => selector.includes('/#/continue') || selector === '/#/sessions')).toBe(true);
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
      replay: served(replayHistory([session([req('msg_1', T0, { write1h: PREFIX })])], PRICES)),
    };
    return textIn(renderSeeded([[['replay'], replay]], createElement(Guide, {}), NOW));
  }

  // Spec ui-declutter-and-cache-actions Behaviour 69: "What you can do" has reopen "with a link to its screen", and
  // "Screens" lists screens of the rail. All sessions is no rail item, so the Guide need not name it.
  it('names Continue', () => {
    expect(guideText()).toMatch(/\bContinue\b/);
  });
});

describe('the glossary', () => {
  const terms: { term: string }[] = [{ term: 'Wake cost' }, { term: 'Reopen' }, { term: 'Mark' }, { term: 'Pin' }, { term: 'Archive' },{ term: 'Stale' }];

  // An entry is a line that opens with the term as a heading, in bold, in a list or in a table.
  it.each(terms)('has an entry for $term', ({ term }) => {
    expect(glossary).toMatch(new RegExp(`^\\s*[#|*-][#|*\\s-]*${term}\\b`, 'im'));
  });
});

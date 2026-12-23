import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Guide } from '../ui/screens/Guide';
import { headings, replayOf } from './homeRig';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { readRepoFile } from './theme';

// Spec e6-live-card Behaviour 31 (ticket #82): the Guide's section on reading a Live card goes on past the details to
// the fuse and Just went cold, the Guide's glossary gains "Just went cold", and the README, the design document and
// the architecture document describe the group, the fuse and the no-live-session panel. The markers are the names the
// spec gives ("Just went cold", "No live session", the fuse and its words "notify in"); the wording around them is the
// writer's. The parts up to the details are in liveCardDocs.test.ts.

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
  it('follows the card from the sentence to Just went cold', () => {
    let rest = guideSection('reading a live card', 'why some costs are ranges');

    const missing = ['sentence', 'meter', 'countdown', 'fuse', 'details', 'just went cold'].filter((part) => {
      const at = rest.indexOf(part);
      if (at >= 0) rest = rest.slice(at + part.length);
      return at < 0;
    });

    expect(missing).toEqual([]);
  });

  it('has an entry for Just went cold in its glossary', () => {
    expect(guideSection('glossary', 'how it works')).toMatch(/\bjust went cold\b/);
  });
});

describe('the documents', () => {
  const docs = [
    { doc: 'README.md', path: '../../README.md' },
    { doc: 'docs/DESIGN.md', path: '../../docs/DESIGN.md' },
    { doc: 'docs/ARCHITECTURE.md', path: '../../docs/ARCHITECTURE.md' },
  ];
  const parts = [
    { part: 'the group Just went cold', marker: /\bjust went cold\b/i },
    { part: 'the fuse', marker: /\bfuse\b|\bnotify in\b/i },
    { part: 'the panel No live session', marker: /\bno live session\b/i },
  ];
  // Behaviour 31 asks each of the three documents for each of the three parts.
  const rows = docs.flatMap((d) => parts.map((p) => ({ ...d, ...p })));

  it.each(rows)('$doc names $part', ({ doc, part, path, marker }) => {
    const text = readRepoFile(path);
    // The architecture document must describe the panel, not carry its heading text: a description that points at
    // Continue and Home when no card is live is accepted as well as the heading "No live session".
    if (doc === 'docs/ARCHITECTURE.md' && part === 'the panel No live session') {
      const heading = marker.test(text);
      const described =
        /\bcontinue\b/i.test(text) && /\bhome\b/i.test(text) && /\b(no|without|empty|none)\b.{0,80}\b(live|card)/is.test(text);
      expect(heading || described).toBe(true);
      return;
    }
    expect(text).toMatch(marker);
  });
});

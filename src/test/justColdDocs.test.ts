import { describe, expect, it } from 'vitest';
import { readRepoFile } from './theme';

// Spec e6-live-card Behaviour 31 (ticket #82): the README, the design document and the architecture document describe
// the group, the fuse and the no-live-session panel. The markers are the names the spec gives ("Just went cold",
// "No live session", the fuse and its words "notify in"); the wording around them is the writer's. The Guide's
// section on reading a Live card and its glossary entry for Just went cold are in liveCardDocs.test.ts.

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

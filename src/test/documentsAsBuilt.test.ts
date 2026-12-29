import { describe, expect, it } from 'vitest';
import { routeFragment } from '../ui/lib/route';
import { readRepoFile } from './theme';

// Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 101. The documents are the software under test, read as text;
// the markers are the names and addresses the spec gives, so the wording around them is the writer's. That the README
// describes no zones or dots is in timeAxisDocs.test.ts.

describe('the README', () => {
  it('says nothing of hook replay', () => {
    const readme = readRepoFile('../../README.md').replace(/\s+/g, ' ');

    expect({ read: readme.includes('cachewise'), found: readme.match(/hook replay/gi) ?? [] }).toEqual({ read: true, found: [] });
  });
});

describe('the architecture document', () => {
  // One paragraph, list item or table row names the screen, the scene and the concept.
  it("names What-if's link to the keep-warm scene", () => {
    const parts = readRepoFile('../../docs/ARCHITECTURE.md').split(/\n[ \t]*\n|\n(?=[ \t]*(?:[-*|]|\d+\.)[ \t])/);
    const markers = [/\bwhat-if\b/i, /\bkeep[- ]warm\b/i, /\bscene\b/i, /\bconcept\b/i];

    expect(parts.filter((part) => markers.every((marker) => marker.test(part)))).not.toEqual([]);
  });
});

describe('the design document', () => {
  it("has a row for the price table's address in its table of screens", () => {
    const design = readRepoFile('../../docs/DESIGN.md');
    const section = /^#{1,6}[ \t]+Screens\b.*\n([\s\S]*?)(?=^#{1,6}[ \t]|(?![\s\S]))/m.exec(design)?.[1] ?? '';
    const addresses = section
      .split('\n')
      .filter((line) => line.trim().startsWith('|'))
      .map((line) => line.trim().split('|')[1] ?? '');

    expect(addresses.filter((cell) => cell.includes(routeFragment({ name: 'settings', section: 'prices' })))).toHaveLength(1);
  });
});

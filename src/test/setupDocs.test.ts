import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Guide } from '../ui/screens/Guide';
import { replayOf } from './homeRig';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { readRepoFile } from './theme';

// Spec e3-landing-and-setup Behaviour 35 and 36, the setup parts: the Guide, the README and the documents point at
// the setup steps, and the glossary defines Connected. The markers are the address, the section's name and the
// term, so the wording around them is the writer's. The rest of both items is in homeDocs.test.ts.

afterEach(() => {
  vi.useRealTimers();
});

/** The Guide's markup from the title of its hook section to the title of the glossary, the section after it. */
function hookSection(): string {
  const markup = renderSeeded([[['replay'], replayOf()]], createElement(Guide, {}), NOW);
  const headings = [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ at: m.index ?? 0, text: said(m[2] ?? '') }));
  const from = headings.find((h) => h.text.includes('hooks and the status line'))?.at ?? markup.length;
  const to = headings.find((h) => h.at > from && h.text.includes('glossary'))?.at ?? markup.length;
  return markup.slice(from, to);
}

describe('the Guide', () => {
  it.each([{ href: '#/setup' }, { href: '#/settings' }])('links the hook section to $href', ({ href }) => {
    const hrefs = [...hookSection().matchAll(/<a\b[^>]*\shref="([^"]*)"/g)].map((m) => m[1]);

    expect(hrefs).toContain(href);
  });
});

describe('the documents', () => {
  const documents: { document: string; path: string }[] = [
    { document: 'the README', path: '../../README.md' },
    { document: 'the architecture document', path: '../../docs/ARCHITECTURE.md' },
    { document: 'the design document', path: '../../docs/DESIGN.md' },
  ];

  it.each(documents)('points $document at the setup steps', ({ path }) => {
    expect(readRepoFile(path)).toMatch(/#\/setup\b|\bset\s+(?:it\s+)?up\s+in\s+two\s+steps\b/i);
  });

  // An entry is a line that opens with the term, as homeDocs.test.ts reads one.
  it('defines Connected in the glossary', () => {
    expect(readRepoFile('../../docs/CONTEXT.md')).toMatch(/^[#|*\s-]*Connected(?:\.?\*\*|\s*[:|(]|\s+-|\s*$)/im);
  });
});

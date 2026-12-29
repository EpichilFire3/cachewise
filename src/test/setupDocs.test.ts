import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Guide } from '../ui/screens/Guide';
import { replayOf } from './homeRig';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { readRepoFile } from './theme';

// Spec e3-landing-and-setup Behaviour 35 and 36, the setup parts: the README and the documents point at the setup
// steps, and the glossary defines Connected. The markers are the address, the section's name and the term, so the
// wording around them is the writer's. The rest of both items is in homeDocs.test.ts. The Guide holds no setup
// instruction (spec ui-declutter-and-cache-actions Behaviour 70).

afterEach(() => {
  vi.useRealTimers();
});

describe('the Guide', () => {
  // Setup's own instructions are a code block to paste, into the settings file (setupSection.test.ts).
  it('holds no code block and names no settings file', () => {
    const markup = renderSeeded([[['replay'], replayOf()]], createElement(Guide, {}), NOW);

    expect({ drawn: said(markup).includes('glossary'), blocks: [...markup.matchAll(/<pre\b/g)].length, file: markup.includes('settings.json') }).toEqual({ drawn: true, blocks: 0, file: false });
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

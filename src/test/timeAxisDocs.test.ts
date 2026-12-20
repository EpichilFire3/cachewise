import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Guide } from '../ui/screens/Guide';
import { replay } from './replayFixtures';
import { renderSeeded, textIn } from './screens';
import { NOW } from './shellFixtures';
import { readRepoFile } from './theme';
import { responseOf } from './verdictFixtures';

// Spec e4-replay-and-session-pages Behaviour 36: "The design document, the architecture document and any Guide or
// README text or picture that describes a replaced chart describe the new one." The replaced charts are the histogram
// and the break-even lines; break-even on its own stays a glossary term. The glossary's new entries and the ranked bars
// are in replayDocs.test.ts. What a picture shows is not read here.

afterEach(() => {
  vi.useRealTimers();
});

const design = { name: 'design document', text: () => readRepoFile('../../docs/DESIGN.md') };
const architecture = { name: 'architecture document', text: () => readRepoFile('../../docs/ARCHITECTURE.md') };
const readme = { name: 'README', text: () => readRepoFile('../../README.md') };
const guide = { name: 'Guide', text: () => textIn(renderSeeded([[['replay'], responseOf(replay())]], createElement(Guide, {}), NOW)) };

describe('the documents on the charts of breaks', () => {
  it.each([design, architecture])('names the zones in the $name', ({ text }) => {
    expect(text()).toMatch(/\bzones?\b/i);
  });

  it.each([design, architecture, readme, guide])('describes no histogram and no break-even chart in the $name', ({ text }) => {
    const read = text().replace(/\s+/g, ' ');

    expect({ read: read.length > 0, replaced: read.match(/\bhistograms?\b|\bbreak-even (?:charts?|lines?|curves?)\b/gi) ?? [] }).toEqual({ read: true, replaced: [] });
  });
});

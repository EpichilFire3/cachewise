import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CacheDiagram } from '../ui/components/CacheDiagram';
import { chainAt, declarationsAt, elementsNamed, type Placed, valueAt, WIDE } from './controlRig';
import { said } from './statementText';
import { attrOf, elementAt, elementOf, readRepoFile } from './theme';

// Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 84: whose side each half of the cache diagram is, in the
// drawing, in its text alternative and in the README's Mermaid copy. The suite has no layout, so a box and a caption
// are each on the half where they stand from the API boundary: by the grid columns the stylesheets give them at the
// desktop width, else by document order. Text is lower case (statementText.ts).

const MINE = 'your computer';
const THEIRS = "anthropic's servers";

const markup = renderToStaticMarkup(createElement(CacheDiagram, { kept: '5 min' }));
const elements = elementsNamed(markup, ['[a-z][\\w-]*']);

const PLACING = ['grid-column', 'grid-column-start', 'grid-area'];

function smallestSaying(matches: (text: string) => boolean, what: string): Placed {
  const found = elements.filter(({ whole }) => matches(said(whole))).sort((a, b) => a.whole.length - b.whole.length)[0];
  if (found === undefined) throw new Error(`the diagram has no ${what}`);
  return found;
}

/** The element and every element around it, outermost first. */
const around = (inner: Placed): Placed[] => elements.filter(({ at, whole }) => at <= inner.at && at + whole.length >= inner.at + inner.whole.length);

/** The grid column the stylesheets start an element in; undefined when they name none. */
function columnOf(item: Placed): number | undefined {
  const chain = chainAt(markup, item.at);
  const prop = declarationsAt(chain, WIDE, undefined, (name) => PLACING.includes(name)).at(-1)?.[0];
  if (prop === undefined) return undefined;
  const parts = (valueAt(chain, PLACING) ?? '').split('/').map((part) => part.trim());
  if (prop === 'grid-area' && parts.length === 1) {
    const areas = valueAt(chain.slice(0, -1), ['grid-template-areas', 'grid-template']) ?? '';
    const rows = [...areas.matchAll(/["']([^"']*)["']/g)].map((m) => (m[1] ?? '').trim().split(/\s+/));
    const index = rows.map((row) => row.indexOf(parts[0] ?? '')).find((at) => at >= 0);
    return index === undefined ? undefined : index + 1;
  }
  const line = Number(parts[prop === 'grid-area' ? 1 : 0]);
  if (!Number.isInteger(line) || line === 0) return undefined;
  // A negative line counts from the far end, so it stands after every positive one.
  return line > 0 ? line : 1000 + line;
}

/** The side of the API boundary an element stands on, read between the two siblings that hold it and the boundary. */
function halfOf(element: Placed): 'before' | 'after' {
  const boundary = elements.find(({ open }) => elementOf(open).classes.includes('flow-boundary'));
  if (boundary === undefined) throw new Error('the diagram has no boundary');
  const own = around(element);
  const line = around(boundary);
  const split = own.findIndex((outer, i) => outer.at !== line[i]?.at);
  const item = own[split];
  const edge = line[split];
  if (item === undefined || edge === undefined) throw new Error('a part of the diagram and the boundary hold one another');
  const column = columnOf(item);
  const edgeColumn = columnOf(edge);
  if (column === undefined || edgeColumn === undefined) return item.at < edge.at ? 'before' : 'after';
  if (column === edgeColumn) throw new Error(`${element.open} stands on the boundary, on neither side`);
  return column < edgeColumn ? 'before' : 'after';
}

/** The captions on the same side of the boundary as the box. */
function captionsBeside(name: RegExp): string[] {
  const half = halfOf(smallestSaying((text) => name.test(text), `box named ${String(name)}`));
  return [MINE, THEIRS].filter((caption) => halfOf(smallestSaying((text) => text === caption, `caption "${caption}"`)) === half);
}

describe('the two sides of the cache diagram', () => {
  const boxes: { box: string; name: RegExp; caption: string }[] = [
    { box: 'You', name: /^you\b/, caption: MINE },
    { box: 'Claude Code', name: /^claude code\b/, caption: MINE },
    { box: 'Model', name: /^(?:the )?model\b/, caption: THEIRS },
    { box: 'Cache', name: /^(?:the )?cache\b/, caption: THEIRS },
  ];

  it.each(boxes)('puts $box on the side captioned $caption', ({ name, caption }) => {
    expect(captionsBeside(name)).toEqual([caption]);
  });

  it('names both sides in the text alternative', () => {
    const given = elements.flatMap(({ open }) => {
      const ids = [attrOf(open, 'aria-labelledby'), attrOf(open, 'aria-describedby')].flatMap((value) => (value ?? '').split(/\s+/)).filter((id) => id !== '');
      const pointedAt = ids.map((id) => markup.indexOf(` id="${id}"`)).map((at) => (at < 0 ? '' : elementAt(markup, markup.lastIndexOf('<', at))));
      return [attrOf(open, 'aria-label') ?? '', ...pointedAt];
    });
    const alternative = said(given.join(' '));

    expect([MINE, THEIRS].filter((caption) => !alternative.includes(caption))).toEqual([]);
  });
});

describe("the README's Mermaid copy", () => {
  it('names its two groups with the same captions', () => {
    const block = /^```mermaid[ \t]*\r?\n([\s\S]*?)^```/m.exec(readRepoFile('../../README.md'))?.[1] ?? '';
    // A group is "subgraph id[title]", "subgraph id["title"]", "subgraph "title"" or "subgraph title".
    const names = [...block.matchAll(/^[ \t]*subgraph[ \t]+(.+?)[ \t]*$/gm)].map((m) => (/\[(.*)\]/.exec(m[1] ?? '')?.[1] ?? m[1] ?? '').replace(/^"|"$/g, '').trim());

    expect(names.sort()).toEqual(["Anthropic's servers", 'Your computer']);
  });
});

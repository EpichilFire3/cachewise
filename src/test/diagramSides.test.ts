import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CacheDiagram } from '../ui/components/CacheDiagram';
import { elementsNamed, type Placed } from './controlRig';
import { said } from './statementText';
import { attrOf, elementAt, readRepoFile } from './theme';

// Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 84: whose side each half of the cache diagram is, in the
// drawing, in its text alternative and in the README's Mermaid copy. The suite has no layout, so a box is on the side
// whose caption shares the smallest element with it. Text is lower case (statementText.ts).

const MINE = 'your computer';
const THEIRS = "anthropic's servers";

const markup = renderToStaticMarkup(createElement(CacheDiagram, { kept: '5 min' }));
const elements = elementsNamed(markup, ['[a-z][\\w-]*']);

const smallest = (found: Placed[]): Placed | undefined => [...found].sort((a, b) => a.whole.length - b.whole.length)[0];

/** The captions in the smallest element that holds the box and at least one caption. */
function captionsAround(name: RegExp): string[] {
  const box = smallest(elements.filter(({ whole }) => name.test(said(whole))));
  if (box === undefined) throw new Error(`the diagram has no box named ${String(name)}`);
  const holding = elements.filter(({ at, whole }) => at <= box.at && at + whole.length >= box.at + box.whole.length);
  const side = smallest(holding.filter(({ whole }) => [MINE, THEIRS].some((caption) => said(whole).includes(caption))));
  return [MINE, THEIRS].filter((caption) => said(side?.whole ?? '').includes(caption));
}

describe('the two sides of the cache diagram', () => {
  const boxes: { box: string; name: RegExp; caption: string }[] = [
    { box: 'You', name: /^you\b/, caption: MINE },
    { box: 'Claude Code', name: /^claude code\b/, caption: MINE },
    { box: 'Model', name: /^(?:the )?model\b/, caption: THEIRS },
    { box: 'Cache', name: /^(?:the )?cache\b/, caption: THEIRS },
  ];

  it.each(boxes)('puts $box on the side captioned $caption', ({ name, caption }) => {
    expect(captionsAround(name)).toEqual([caption]);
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

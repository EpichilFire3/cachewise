import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inMode, squash, triggersIn } from './chartTipsRig';
import { listsIn, restoreStorage } from './displayModeRig';
import { elementsIn } from './fakePage';
import { type Misplaced, misplacedLists, PHRASING_ONLY } from './tipPlacement';

// Bug #89: "Given Accessible mode, when a Tip is rendered inside a paragraph, heading, summary, small or span with no
// collector above it, then a test fails, also on screens and branches the demo never draws (unpriced, empty states)."
// The planted cases below hold the reader of that bug (tipPlacement.ts), which finds where a source places a list.
// Each planted case is one file alone, so a fault in the real tree does not show there; the Tip, WorkingList and
// collectors it imports are known by path.

const named = (found: Misplaced[]): string[] => found.map((m) => `${m.file}:${m.line}: <${m.what}> inside <${m.inside}>`);

// Spec ui-declutter-and-cache-actions Behaviour 10 took the working list away: a figure "is printed in full instead",
// so a Tip may stand in any phrasing element with nothing above it to move a list. Drawn from the figure itself, this
// covers the branches no screen draws too.
describe('a figure in Accessible', () => {
  afterEach(() => {
    restoreStorage();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('is printed in full with no list and no tooltip inside every phrasing element', async () => {
    const tags = [...PHRASING_ONLY];
    const build = async (): Promise<ReactElement> => {
      const { Statement } = await import('../ui/components/Figure');
      const cost = { point: 1.058, low: 0.85, high: 1.32 };
      return createElement('div', null, ...tags.map((tag) => createElement(tag, { key: tag }, createElement(Statement, { tokens: 423_152, cost }))));
    };

    const read = await inMode('accessible', build, (page) => ({
      texts: elementsIn(page.root).flatMap((e) => (e.parentNode?.nodeName === 'DIV' && PHRASING_ONLY.has(e.nodeName.toLowerCase()) ? [squash(e.textContent)] : [])),
      lists: listsIn(page.root).length,
      triggers: triggersIn(page.root).length,
    }));

    expect(read).toEqual({ texts: tags.map(() => squash('423,152 tokens ($0.85 to $1.32)')), lists: 0, triggers: 0 });
  });
});

describe('a Tip planted inside phrasing content', () => {
  it('is named by file and line in a branch no screen draws', () => {
    const planted = new Map([
      [
        'screens/Planted.tsx',
        [
          "import { Tip } from '../components/Tip';",
          'export function Planted({ unpriced }: { unpriced: number }) {',
          '  return (',
          '    <section className="panel">',
          '      {unpriced > 0 && (',
          '        <p className="warn">',
          '          <Tip tip="no price">{unpriced}</Tip> requests have no price',
          '        </p>',
          '      )}',
          '    </section>',
          '  );',
          '}',
        ].join('\n'),
      ],
    ]);

    expect(named(misplacedLists(planted))).toEqual(['screens/Planted.tsx:7: <Tip> inside <p>']);
  });

  const cases: { what: string; source: string; found: string[] }[] = [
    {
      what: 'in a component placed in a small, at the place it is placed',
      source: [
        "import { Tip } from '../components/Tip';",
        "const Cost = () => <Tip tip='inputs'>12 tokens</Tip>;",
        'export const Line = () => (',
        '  <div><small>cost <Cost /></small></div>',
        ');',
      ].join('\n'),
      found: ['components/Planted.tsx:4: <Cost> inside <small>'],
    },
    {
      what: 'in a local a heading renders',
      source: [
        "import { Tip } from './Tip';",
        'export function Head({ name }: { name: string }) {',
        "  const tipped = <Tip tip='where the name came from'>{name}</Tip>;",
        '  return <h2>{tipped}</h2>;',
        '}',
      ].join('\n'),
      found: ['components/Planted.tsx:3: <Tip> inside <h2>'],
    },
    {
      what: 'in a summary, and in a span inside a collector placed in a span',
      source: [
        "import { Tip } from './Tip';",
        "import { WithWorkings } from './WithWorkings';",
        'export const Fold = () => (',
        "  <details><summary>runs <Tip tip='counted'>3</Tip></summary></details>",
        ');',
        'export const Inline = () => (',
        "  <span><WithWorkings><Tip tip='x'>1</Tip></WithWorkings></span>",
        ');',
      ].join('\n'),
      found: ['components/Planted.tsx:4: <Tip> inside <summary>', 'components/Planted.tsx:7: <WithWorkings> inside <span>'],
    },
  ];

  it.each(cases)('is found $what', ({ source, found }) => {
    expect(named(misplacedLists(new Map([['components/Planted.tsx', source]])))).toEqual(found);
  });
});

describe('a Tip a collector moves', () => {
  it('is not named under a Sentence, nor in a cell of a component every TipRow holds', () => {
    const planted = new Map([
      [
        'components/Planted.tsx',
        [
          "import { Sentence } from './Sentence';",
          "import { Tip } from './Tip';",
          "import { TipRow } from './TipRow';",
          "const Cell = () => <td><span><Tip tip='inputs'>12</Tip></span></td>;",
          'export const Said = () => (',
          "  <Sentence>costs <small><Tip tip='inputs'>12</Tip></small></Sentence>",
          ');',
          'export const Rows = () => (',
          '  <tbody><TipRow cols={1}><Cell /></TipRow></tbody>',
          ');',
        ].join('\n'),
      ],
    ]);

    expect(named(misplacedLists(planted))).toEqual([]);
  });

  it('is named once the same component is also placed outside a collector', () => {
    const planted = new Map([
      [
        'components/Planted.tsx',
        [
          "import { Tip } from './Tip';",
          "import { TipRow } from './TipRow';",
          "const Cell = () => <span><Tip tip='inputs'>12</Tip></span>;",
          'export const Rows = () => <tbody><TipRow cols={1}><td><Cell /></td></TipRow></tbody>;',
          'export const Loose = () => <div><Cell /></div>;',
        ].join('\n'),
      ],
    ]);

    expect(named(misplacedLists(planted))).toEqual(['components/Planted.tsx:3: <Tip> inside <span>']);
  });
});

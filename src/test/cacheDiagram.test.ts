import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResponse } from '../server/app';
import { chainAt, elementsNamed, type Placed, valueAt, WIDE } from './controlRig';
import { homeOver } from './homeMarkup';
import { DEFINITION, noLogsReplay, replayOf } from './homeRig';
import { PREFIX } from './replayFixtures';
import { said } from './statementText';
import { attrOf, bothSheets, type El, elementAt, inMedia, readRepoFile, rootVars, splitTop, unconditional } from './theme';
import { selects } from './timeAxisRig';

// Spec ui-declutter-and-cache-actions Behaviour 27 and 28, the cache diagram on Home, and Behaviour 80, the same diagram
// in the README as a Mermaid block. The suite has no layout, so where things stand in the drawing is not read. Text is
// lower case (statementText.ts).

afterEach(() => {
  vi.useRealTimers();
});

const WARM = 'warm: only what is new is read';
const COLD = 'cold: the whole conversation is read again';

/** The figure on Home that holds both arrow labels. */
function diagramIn(markup: string): Placed {
  const found = elementsNamed(markup, ['figure']).find(({ whole }) => [WARM, COLD].every((label) => said(whole).includes(label)));
  if (found === undefined) throw new Error('Home has no figure with both arrow labels');
  return found;
}

/** The text drawn: an aria-label is an attribute, so it is not read here. */
const drawnText = (diagram: Placed): string => said(diagram.whole);

/** What a screen reader is given for the drawing: its label and the elements it is named or described by. */
function alternativeOf(markup: string, { open }: Placed): string {
  const ids = [attrOf(open, 'aria-labelledby'), attrOf(open, 'aria-describedby')].flatMap((value) => (value ?? '').split(/\s+/)).filter((id) => id !== '');
  const pointedAt = ids.map((id) => {
    const at = markup.indexOf(` id="${id}"`);
    return at < 0 ? '' : elementAt(markup, markup.lastIndexOf('<', at));
  });
  return said([attrOf(open, 'aria-label') ?? '', ...pointedAt].join(' '));
}

const PARTS = [/\byou\b/, /\bclaude code\b/, /\bapi\b/, /\bmodel\b/, /\bcache\b/];

const missingFrom = (text: string, patterns: RegExp[]): string[] => patterns.filter((pattern) => !pattern.test(text)).map(String);

/** Every element of the drawing, the figure first, each with the elements around it. */
function partsOf(markup: string): El[][] {
  const diagram = diagramIn(markup);
  return [...diagram.whole.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].map((m) => chainAt(markup, diagram.at + (m.index ?? 0)));
}

/** Whether the element, or its ::before when that one is drawn, has a dashed line down one of its sides. */
function hasDashedSide(chain: El[], isBefore: boolean): boolean {
  if (isBefore && ['none', 'normal'].includes(valueAt(chain, ['content'], WIDE, true) ?? 'none')) return false;
  return ['inline-start', 'inline-end', 'left', 'right'].some((side) =>
    /\bdashed\b/.test(valueAt(chain, [`border-${side}`, `border-${side}-style`], WIDE, isBefore) ?? ''),
  );
}

type Drawn = '' | '::before' | '::after';

/** Whether the selector reaches the element itself, or the pseudo-element of it that is asked for. */
function reaches(selector: string, drawn: Drawn, chain: El[]): boolean {
  if (drawn === '') return !selector.includes('::') && selects(selector, chain);
  return selector.endsWith(drawn) && selects(selector.slice(0, -drawn.length).replace(/(^|[\s>+~])$/, '$1*'), chain);
}

const PAINT = /^(?:color|fill|stroke|background|border|outline|box-shadow|text-decoration)/;

/** Every declaration that can colour the element, its ::before or its ::after at any width, by a rule or its style; rules for a preference or print are left out. */
function paintsOf(chain: El[]): [string, string][] {
  const screen = bothSheets.filter(({ media }) => media === null || !/print|prefers-|forced-colors/.test(media));
  const ruled = (['', '::before', '::after'] as const).flatMap((drawn) =>
    screen.filter(({ selectors }) => selectors.some((selector) => reaches(selector, drawn, chain))).flatMap(({ decls }) => decls),
  );
  const inStyle = splitTop(chain.at(-1)?.values?.['style'] ?? '', ';').map((decl): [string, string] => {
    const at = decl.indexOf(':');
    return [decl.slice(0, at).trim(), decl.slice(at + 1).trim()];
  });
  return [...ruled, ...inStyle].filter(([prop]) => PAINT.test(prop));
}

const LIGHT_VARS = rootVars(unconditional);
const DARK_VARS = rootVars(inMedia(/prefers-color-scheme\s*:\s*dark/));

const LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\(|\b(?:black|white|gr[ae]y|silver|red|green|blue|yellow|orange|purple|brown|pink|navy|teal)\b/i;

const tokensIn = (value: string): string[] => [...value.matchAll(/var\(\s*--([\w-]+)/g)].map((m) => m[1] ?? '');

/** Whether the value holds a colour that stays the same in the dark scheme: a literal one, or a token that stands for one and that the dark scheme leaves alone. */
function holdsFixedColour(value: string): boolean {
  if (LITERAL.test(value.replace(/var\(\s*--[\w-]+\s*(?:,[^()]*)?\)/g, ''))) return true;
  return tokensIn(value).some((name) => !(name in DARK_VARS) && holdsFixedColour(LIGHT_VARS[name] ?? ''));
}

/** Whether the value names a token the dark scheme sets, itself or through another token. */
const holdsDarkToken = (value: string): boolean => tokensIn(value).some((name) => name in DARK_VARS || holdsDarkToken(LIGHT_VARS[name] ?? ''));

describe('the cache diagram on Home', () => {
  it('names its parts and labels its two arrows', () => {
    const text = drawnText(diagramIn(homeOver()));

    expect({ parts: missingFrom(text, PARTS), labels: [WARM, COLD].filter((label) => !text.includes(label)) }).toEqual({ parts: [], labels: [] });
  });

  // "It has a text alternative that states the same."
  it('has a text alternative that names the same parts and both states', () => {
    const markup = homeOver();

    expect(missingFrom(alternativeOf(markup, diagramIn(markup)), [...PARTS, /\bwarm\b/, /\bcold\b/])).toEqual([]);
  });

  const windows: { what: string; replay: () => ReplayResponse; fiveMinutes: boolean; oneHour: boolean }[] = [
    { what: 'a 5-minute history', replay: () => replayOf(), fiveMinutes: true, oneHour: false },
    { what: 'a 1-hour history', replay: () => replayOf({ write1h: PREFIX }), fiveMinutes: false, oneHour: true },
    { what: 'the example, with no logs', replay: noLogsReplay, fiveMinutes: false, oneHour: true },
  ];

  it.each(windows)('names the cache window of $what', ({ replay, fiveMinutes, oneHour }) => {
    const text = drawnText(diagramIn(homeOver(replay())));

    expect({ fiveMinutes: /\b5[\s-]?m/.test(text), oneHour: /\b1[\s-]?h/.test(text) }).toEqual({ fiveMinutes, oneHour });
  });

  // Behaviour 27 to 30 give the order: the definition, the diagram, the two tiles, the panel.
  it('stands between the definition and the stakes tiles', () => {
    const text = said(homeOver());
    const places = [DEFINITION, WARM, 'a late reply costs', 'back in time'].map((part) => text.indexOf(part));

    expect({ missing: places.filter((at) => at < 0).length, places }).toEqual({ missing: 0, places: [...places].sort((a, b) => a - b) });
  });

  // "a dashed vertical boundary labelled "API""
  it('draws a dashed line for the boundary', () => {
    const dashed = partsOf(homeOver()).filter((chain) => hasDashedSide(chain, false) || hasDashedSide(chain, true));

    expect(dashed.length).toBeGreaterThanOrEqual(1);
  });

  // "Given the dark colour scheme ... the diagram's lines and text use the dark scheme's text and line colours."
  // Text with no colour of its own takes the page's, which follows the scheme.
  it('paints its text and lines in colours the dark scheme sets', () => {
    const paints = partsOf(homeOver()).flatMap(paintsOf);
    const lines = paints.filter(([prop, value]) => prop.startsWith('border') && holdsDarkToken(value));

    expect({ hasLines: lines.length > 0, fixed: paints.filter(([, value]) => holdsFixedColour(value)) }).toEqual({ hasLines: true, fixed: [] });
  });
});

describe('the cache diagram in the README', () => {
  const readme = readRepoFile('../../README.md');
  const block = /^```mermaid[ \t]*\r?\n([\s\S]*?)^```/m.exec(readme);

  /** The block's source on one line, without its comments and with a line break in a label read as a space. */
  const source = (block?.[1] ?? '')
    .replace(/^[ \t]*%%.*$/gm, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  it('is a Mermaid flowchart with the four nodes and the API boundary', () => {
    const nodes = [WARM, COLD].reduce((left, label) => left.replace(new RegExp(label, 'gi'), ' '), source);

    expect({ flowchart: /^(?:flowchart|graph)\b/.test(source), missing: missingFrom(nodes, [/\bYou\b/, /\bClaude Code\b/, /\bModel\b/, /\bCache\b/, /\bAPI\b/]) }).toEqual({
      flowchart: true,
      missing: [],
    });
  });

  it('labels both arrows as Home does', () => {
    expect([WARM, COLD].filter((label) => !source.toLowerCase().includes(label))).toEqual([]);
  });

  // The opening section may have a heading of its own, so one level-2 heading may stand before the block.
  it('stands under the opening section', () => {
    const before = readme.slice(0, block?.index ?? readme.length).replace(/^```[\s\S]*?^```/gm, '');

    expect({ found: block !== null, sectionsBefore: Math.max(1, (before.match(/^##[ \t]/gm) ?? []).length) }).toEqual({ found: true, sectionsBefore: 1 });
  });
});

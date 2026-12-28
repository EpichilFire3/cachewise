import { afterEach, describe, expect, it, vi } from 'vitest';
import { buttonsIn, declared, elementAt, elementOf, elementWithValues, ownRules, resolve, rootVars, rulesCovering, unconditional, words, type El } from './theme';
import { textOf } from './liveFixtures';
import { buttonInCell, buttonWith, detailMarkup, liveMarkup, sessionsMarkup } from './themeScreens';

// ui-revision Behaviour 5 and 6 (ticket #48). Buttons come in three kinds by class name on a button
// element (bundle seam): primary (the class primary, filled), secondary (no kind class, outlined) and
// quiet (the class quiet, text only, accent colour). Cancel notify is not primary (L1 Behaviour 18,
// ticket #82); Plan usage is secondary (Behaviour 40, ticket #98); table sort headers are quiet; no panel holds more than one primary button. The select, number input
// and checkbox have the secondary button's font, font size, border colour and corner radius. The theme's
// stylesheet is read as rules and matched against the rendered markup; the cascade is read in file
// order, the last value winning (ledger Ruling R3-9).

afterEach(() => {
  vi.useRealTimers();
});

const vars = rootVars(unconditional);

const SECONDARY = elementWithValues('<button type="button">');
const PRIMARY = elementWithValues('<button type="button" class="primary">');
const QUIET = elementWithValues('<button type="button" class="quiet">');

const UNFILLED = ['none', 'transparent', 'inherit', 'initial', 'unset'];

describe('button kinds', () => {
  it('fills a primary button', () => {
    const fills = declared(ownRules(PRIMARY, 'primary'), ['background', 'background-color']).map((v) => v.trim());

    expect({ filled: fills.some((v) => !UNFILLED.includes(v)), fills }).toMatchObject({ filled: true });
  });

  it('outlines a secondary button', () => {
    const borders = declared(rulesCovering(SECONDARY), ['border', 'border-width']).flatMap((v) => words(resolve(v, vars)));

    expect({ outlined: borders.some((w) => /^\d*\.?\d+(px|rem|em)$/.test(w) && Number.parseFloat(w) > 0), borders }).toMatchObject({
      outlined: true,
    });
  });

  it('draws a quiet button as text only, with no fill and no border', () => {
    const own = ownRules(QUIET, 'quiet');
    const fills = declared(own, ['background', 'background-color']).map((v) => v.trim());
    const borders = declared(own, ['border', 'border-style', 'border-width', 'border-color']);
    const unbordered = borders.some((v) => ['none', '0', '0px'].includes(v.trim()) || words(v).includes('transparent') || words(v).includes('none'));

    expect({ unfilled: fills.some((v) => v === 'none' || v === 'transparent'), unbordered, fills, borders }).toMatchObject({
      unfilled: true,
      unbordered: true,
    });
  });

  it('letters a quiet button in the accent colour', () => {
    expect(declared(ownRules(QUIET, 'quiet'), ['color'])).toContain('var(--accent)');
  });
});

/** The number of primary buttons inside each element carrying the class panel. */
function primariesPerPanel(markup: string): number[] {
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)]
    .filter((m) => elementOf(m[0]).classes.includes('panel'))
    .map((m) => buttonsIn(elementAt(markup, m.index ?? 0)).filter((b) => elementOf(b.tag).classes.includes('primary')).length);
}

/** The opening tag of the first button whose whole visible text is the phrase, attribute values read. */
function buttonReading(markup: string, phrase: string): El {
  return elementWithValues(buttonsIn(markup).find((b) => textOf(b.inner).trim() === phrase)?.tag ?? '');
}

describe('button roles', () => {
  // Spec Behaviour 40 (ticket #98): "Plan usage is a secondary button"; the secondary kind carries no kind class.
  it('draws Plan usage as a secondary button', () => {
    const button = buttonWith(liveMarkup(), 'plan usage');

    expect({ tag: button.tag, kinds: button.classes.filter((c) => c === 'primary' || c === 'quiet') }).toEqual({ tag: 'button', kinds: [] });
  });

  // Spec L1 Behaviour 18 (ticket #82): the pending notify's button reads "Cancel", is named "Cancel notify"
  // to assistive technology, and is an ordinary button, not the primary kind. The name is read as the
  // aria-label, else the visible text (ledger Ruling on the accessible name).
  it('draws the Cancel notify button reading Cancel, named Cancel notify, and not of the primary kind', () => {
    const cancel = buttonReading(liveMarkup(), 'cancel');

    expect({ tag: cancel.tag, name: cancel.values?.['aria-label'] ?? 'Cancel', primary: cancel.classes.includes('primary') }).toEqual({
      tag: 'button',
      name: 'Cancel notify',
      primary: false,
    });
  });

  it('marks the sort header of the Sessions table as quiet', () => {
    expect(buttonInCell(sessionsMarkup(), 'th').classes).toContain('quiet');
  });

  // Live over a card with a notify due, and the session detail.
  const screens: { name: string; markup: () => string }[] = [
    { name: 'Live with a notify due', markup: liveMarkup },
    { name: 'the session detail', markup: detailMarkup },
  ];

  it.each(screens)('holds no more than one primary button in any panel of $name', ({ markup }) => {
    const counts = primariesPerPanel(markup());

    expect({ panels: counts.length > 0, crowded: counts.filter((c) => c > 1) }).toEqual({ panels: true, crowded: [] });
  });
});

const BORDER_STYLES = ['none', 'hidden', 'dotted', 'dashed', 'solid', 'double', 'groove', 'ridge', 'inset', 'outset'];

/** The last value the unconditional rules covering the element give the first of the properties found, var() resolved. */
function lastOf(el: El, props: string[]): string | undefined {
  const value = declared(rulesCovering(el), props).at(-1);
  return value === undefined ? undefined : resolve(value, vars).trim();
}

/** The colour words of the last border or border-color value: widths and styles dropped. */
function borderColour(el: El): string | undefined {
  const value = lastOf(el, ['border', 'border-color']);
  if (value === undefined) return undefined;
  return words(value)
    .filter((w) => !/^-?\d*\.?\d+[a-z%]*$/.test(w) && !BORDER_STYLES.includes(w))
    .join(' ');
}

function controlStyle(el: El): { font: string | undefined; size: string | undefined; border: string | undefined; radius: string | undefined } {
  return {
    font: lastOf(el, ['font-family', 'font']),
    size: lastOf(el, ['font-size', 'font']),
    border: borderColour(el),
    radius: lastOf(el, ['border-radius']),
  };
}

describe('controls', () => {
  it('gives the secondary button a font, font size, border colour and corner radius', () => {
    const style = controlStyle(SECONDARY);

    expect(Object.entries(style).filter(([, v]) => v === undefined || v === '').map(([k]) => k)).toEqual([]);
  });

  const controls: { name: string; el: El }[] = [
    { name: 'select', el: elementWithValues('<select>') },
    { name: 'number input', el: elementWithValues('<input type="number">') },
    { name: 'checkbox', el: elementWithValues('<input type="checkbox">') },
  ];

  it.each(controls)('gives the $name the font, font size, border colour and corner radius of the secondary button', ({ el }) => {
    expect(controlStyle(el)).toEqual(controlStyle(SECONDARY));
  });
});

import { describe, expect, it } from 'vitest';
import { bothSheets, compoundCovers, type El, elementOf, lastCompound, resolve, rootVars, type Rule, splitTop, words } from './theme';

// Spec Behaviour 17: "Actions may appear on hover of their row or card; on a device with no hover they are
// shown all the time." Behaviour 18: in Accessible "an action that Regular reveals on hover is always shown;
// ... every click target is at least 44px by 44px; animation and transitions are off whatever the operating
// system asks." Read from the theme's and the shell's stylesheets (theme.ts). Accessible rules are those
// whose selector carries [data-mode="accessible"], the attribute the bundle names on the element with class
// shell (ledger Ruling G); sizes and motion are read as Rulings H and I say, hover reveals as Ruling J says.

const ACCESSIBLE = /\[\s*data-mode\s*=\s*["']?accessible["']?\s*\]/;
const REGULAR_ONLY = /\[\s*data-mode\s*=\s*["']?regular["']?\s*\]|:not\(\s*\[\s*data-mode\s*=\s*["']?accessible["']?\s*\]\s*\)/;
const STATES = /:(?:hover|focus-within|focus-visible|focus)(?![\w-])/g;
const STATE = /:(?:hover|focus-within|focus-visible|focus)(?![\w-])/;
const HOVER_ONLY_MEDIA = /\(\s*(?:any-)?hover\s*:\s*hover\s*\)/;
const NO_HOVER_MEDIA = /\(\s*(?:any-)?hover\s*:\s*none\s*\)/;

/** The hover-revealed actions of a row or card: the elements carrying the `reveal` class. */
const ACTION = /\.reveal(?![\w-])/;

const vars = rootVars(() => true);

/** Declarations of the unconditional Accessible rules whose selector's last compound covers the element. */
function accessibleDecls(el: El, inMedia: (media: string | null) => boolean = (media) => media === null): [string, string][] {
  return bothSheets
    .filter((rule) => inMedia(rule.media) && rule.selectors.some((s) => ACCESSIBLE.test(s) && compoundCovers(lastCompound(s), el)))
    .flatMap((rule) => rule.decls);
}

/** A length in px: px or rem (16px), var() resolved, max() read as its largest part; NaN for anything else. */
function pixels(value: string): number {
  const text = resolve(value, vars).trim().toLowerCase();
  const max = /^max\((.*)\)$/.exec(text);
  if (max !== null) return Math.max(...splitTop(max[1] ?? '', ',').map(pixels));
  const length = /^(-?[\d.]+)(px|rem)$/.exec(text);
  if (length === null) return Number.NaN;
  return Number(length[1]) * (length[2] === 'rem' ? 16 : 1);
}

function largest(decls: [string, string][], props: string[]): number {
  return Math.max(...decls.filter(([p]) => props.includes(p)).map(([, v]) => pixels(v)).filter(Number.isFinite));
}

describe('click targets in Accessible', () => {
  const targets: { tag: string; el: El }[] = [
    { tag: 'button', el: elementOf('<button type="button">') },
    { tag: 'link', el: elementOf('<a href="#/live">') },
    { tag: 'checkbox', el: elementOf('<input type="checkbox">') },
    { tag: 'select', el: elementOf('<select>') },
    { tag: 'summary', el: elementOf('<summary>') },
  ];

  it.each(targets)('gives a $tag at least 44px by 44px', ({ el }) => {
    const decls = accessibleDecls(el);
    const size = {
      height: largest(decls, ['min-height', 'min-block-size', 'height', 'block-size']),
      width: largest(decls, ['min-width', 'min-inline-size', 'width', 'inline-size']),
    };

    expect({ height: size.height >= 44, width: size.width >= 44 }).toEqual({ height: true, width: true });
  });
});

/** A time of at most 0.01ms: motion that does not move. */
function still(value: string): boolean {
  const time = /^([\d.]+)(ms|s)?$/.exec(value.trim());
  if (time === null) return false;
  return Number(time[1]) * (time[2] === 's' ? 1000 : 1) <= 0.01;
}

/** Whether the declarations turn the kind of motion (animation or transition) off. */
function off(decls: [string, string][], kind: 'animation' | 'transition'): boolean {
  return decls.some(([prop, value]) => {
    const parts = words(value);
    if (prop === kind) return parts.includes('none') || parts.some(still);
    if (prop === `${kind}-name` || prop === `${kind}-property`) return parts.includes('none');
    if (prop === `${kind}-duration`) return splitTop(value, ',').every(still);
    return false;
  });
}

describe('motion in Accessible', () => {
  it('turns animation and transitions off outside any motion preference query', () => {
    const decls = accessibleDecls(elementOf('<div class="any">'), (media) => media === null || !/prefers-reduced-motion/.test(media));

    expect({ animation: off(decls, 'animation'), transition: off(decls, 'transition') }).toEqual({ animation: true, transition: true });
  });
});

const bare = (selector: string): string => lastCompound(selector).replace(STATES, '');

function hidesIt(decls: [string, string][]): boolean {
  return decls.some(([p, v]) => (p === 'opacity' && Number(v) === 0) || (p === 'visibility' && v === 'hidden') || (p === 'display' && v === 'none'));
}

function showsIt(decls: [string, string][]): boolean {
  return decls.some(([p, v]) => (p === 'opacity' && Number(v) > 0) || (p === 'visibility' && v === 'visible') || (p === 'display' && v !== 'none'));
}

/** The elements, by the last compound of their selector, that a rule shows on :hover or :focus-within. */
const revealedOnHover = [
  ...new Set(bothSheets.filter((rule) => showsIt(rule.decls)).flatMap((rule) => rule.selectors.filter((s) => /:hover(?![\w-])/.test(s)).map(bare))),
];

/** The rules that hide that element outside any hover or focus state. */
function hidingRules(target: string): Rule[] {
  return bothSheets.filter((rule) => hidesIt(rule.decls) && rule.selectors.some((s) => !STATE.test(s) && bare(s) === target));
}

/** Whether a rule shows the element, stateless, by a selector the predicate accepts and in media the predicate accepts. */
function shownBy(target: string, selector: (s: string) => boolean, media: (m: string | null) => boolean): boolean {
  return bothSheets.some((rule) => media(rule.media) && showsIt(rule.decls) && rule.selectors.some((s) => selector(s) && !STATE.test(s) && bare(s) === target));
}

describe('actions revealed on hover', () => {
  it('shows them all the time on a device with no hover', () => {
    // Behaviour 17 covers actions only: the `.reveal` rules. An illustration caption (.early-played) that hover or
    // focus shows is not an action, so it is not counted here.
    const actions = revealedOnHover.filter((target) => ACTION.test(target));
    const hiddenWithoutHover = actions.filter(
      (target) =>
        hidingRules(target).some((rule) => rule.media === null || !HOVER_ONLY_MEDIA.test(rule.media)) &&
        !shownBy(target, () => true, (media) => media !== null && NO_HOVER_MEDIA.test(media)),
    );

    expect({ actionsFound: actions.length > 0, hiddenWithoutHover }).toEqual({ actionsFound: true, hiddenWithoutHover: [] });
  });

  it('always shows them in Accessible', () => {
    const hiddenInAccessible = revealedOnHover.filter(
      (target) =>
        hidingRules(target).some((rule) => !rule.selectors.every((s) => REGULAR_ONLY.test(s))) &&
        !shownBy(target, (s) => ACCESSIBLE.test(s), (media) => media === null),
    );

    expect(hiddenInAccessible).toEqual([]);
  });
});

import { createElement } from 'react';
import { buildLiveCards } from '../core/live';
import { Live } from '../ui/screens/Live';
import { SEC } from './jsonl';
import { ctxAt, NO_ADVICE, SESSION_ID } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { liveResponse } from './shellFixtures';
import { compoundCovers, elementOf, lastCompound, rules, rulesCovering, sheetRules, unconditional, type El, type Rule } from './theme';
import { NOW, view } from './themeScreens';

// Readers for the panel and button-kind tests of ui-revision Behaviour 1, 2, 5, 6 and 7: the Live screen
// over one waiting card with a notify due (so it shows both primary buttons the spec names, Check plan
// usage and Cancel notify), the rules of both stylesheets, the rules whose own selector names a class, and
// the elements still open at a point in rendered markup. renderSeeded pins the clock, so each caller
// restores real timers in its own afterEach.

/** The Live screen over one waiting card whose notify is due in 3:40. */
export function liveMarkup(): string {
  const [card] = buildLiveCards([view], { [SESSION_ID]: NOW - MIN }, ctxAt(NOW, NO_ADVICE, { [SESSION_ID]: NOW + 3 * MIN + 40 * SEC }));
  if (card === undefined) throw new Error('the fixture session is not live');
  return renderSeeded([[['live'], liveResponse([card])]], createElement(Live), NOW);
}

/** The rules of the theme's stylesheet followed by the shell's, in file order. */
export const bothSheets: Rule[] = [...rules, ...sheetRules('../ui/shell.css')];

export const anyMedia = (): boolean => true;

/**
 * Rules in scope covering the element through a selector whose last compound names the class itself, so
 * a reset on `*` or a bare tag rule is not read as the class's own declaration.
 */
export function ownRules(el: El, cls: string, scope: (rule: Rule) => boolean = unconditional, from: Rule[] = rules): Rule[] {
  const own = new RegExp(`\\.${cls}(?![\\w-])`);
  return rulesCovering(el, undefined, scope, from).filter((rule) =>
    rule.selectors.some((s) => {
      const compound = lastCompound(s);
      return own.test(compound) && compoundCovers(compound, el);
    }),
  );
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/** The elements still open where `index` falls in the markup, outermost first. */
export function openAncestors(markup: string, index: number): El[] {
  const stack: { name: string; el: El }[] = [];
  for (const m of markup.slice(0, index).matchAll(/<(\/?)([a-zA-Z][\w-]*)\b[^>]*?(\/?)>/g)) {
    const name = (m[2] ?? '').toLowerCase();
    if (m[1] === '/') {
      const at = stack.map((e) => e.name).lastIndexOf(name);
      if (at >= 0) stack.splice(at);
    } else if (m[3] !== '/' && !VOID.has(name)) {
      stack.push({ name, el: elementOf(m[0]) });
    }
  }
  return stack.map((e) => e.el);
}

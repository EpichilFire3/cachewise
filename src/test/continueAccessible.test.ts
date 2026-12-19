import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import { COLD, UNPRICED, WARM } from './continueFixtures';
import { openContinue } from './continueRig';
import { restoreStorage } from './displayModeRig';
import { popovers, textIn, withoutPopovers } from './screens';

// Ticket #75, spec e5-continue-screen Behaviour 15: "Every figure on the card carries its working, in a popover in
// Regular and as printed text in Accessible. Neither mode hides anything the other shows." The same session is
// drawn in each mode at the same instant, and the words of one are looked for in the other.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function markupIn(mode: 'regular' | 'accessible', session: ContinueSession): Promise<string> {
  const page = await openContinue([session], mode);
  const markup = page.markup();
  await page.close();
  return markup;
}

/** The distinct words and figures of a text, lower case, the punctuation around them dropped. */
const wordsOf = (text: string): string[] => [...new Set(text.toLowerCase().match(/[\p{L}\p{N}$]+(?:[.,:'-][\p{L}\p{N}]+)*/gu) ?? [])];

/**
 * The markup with every element carrying the class `sr-only` (text for screen readers, such as the label of the
 * icon that opens a popover) taken out, its content and its tags: the label of a trigger is not a figure or a working.
 */
function withoutScreenReaderText(markup: string): string {
  let out = '';
  let at = 0;
  for (const open of markup.matchAll(/<([a-zA-Z][\w-]*)\b[^>]*\sclass="(?:[^"]*\s)?sr-only(?:\s[^"]*)?"[^>]*>/g)) {
    const from = open.index ?? 0;
    if (from < at) continue;
    const tags = new RegExp(`<(/?)${open[1] ?? ''}\\b[^>]*>`, 'g');
    tags.lastIndex = from + open[0].length;
    let depth = 1;
    let to = markup.length;
    for (let next = tags.exec(markup); next !== null; next = tags.exec(markup)) {
      depth += next[1] === '/' ? -1 : 1;
      if (depth === 0) {
        to = tags.lastIndex;
        break;
      }
    }
    out += markup.slice(at, from);
    at = to;
  }
  return out + markup.slice(at);
}

describe('Continue in Accessible', () => {
  const rows: { name: string; session: ContinueSession }[] = [
    { name: 'a cold card', session: COLD },
    { name: 'a warm card', session: WARM },
    { name: 'a card with no price', session: UNPRICED },
  ];

  it.each(rows)('prints every word Regular shows or holds in a popover, on $name', async ({ session }) => {
    const regular = await markupIn('regular', session);
    const accessible = await markupIn('accessible', session);

    const printed = wordsOf(textIn(withoutPopovers(accessible)));
    expect({ workings: popovers(regular).length > 0, missing: wordsOf(textIn(withoutScreenReaderText(regular))).filter((word) => !printed.includes(word)) }).toEqual({ workings: true, missing: [] });
  });
});

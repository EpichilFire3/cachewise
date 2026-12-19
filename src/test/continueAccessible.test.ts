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
    expect({ workings: popovers(regular).length > 0, missing: wordsOf(textIn(regular)).filter((word) => !printed.includes(word)) }).toEqual({ workings: true, missing: [] });
  });
});

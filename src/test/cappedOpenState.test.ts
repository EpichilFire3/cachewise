import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { norm, settle } from './detailsRig';
import { openMode, restoreStorage, type ModePage } from './displayModeRig';
import { elementsIn, type FakeElement } from './fakePage';
import { T0 } from './jsonl';

// ui-revision Behaviour 20: whether a capped list is open is not remembered. The technical constraints keep
// only the display mode in browser storage, under one key. Storage is faked at its boundary by displayModeRig.ts
// and starts empty, so after Show all is pressed it still holds nothing. openMode loads the application modules
// afresh, so Capped is imported inside the build, with the React it renders with.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Clicks the first button under the root whose text holds the phrase, as Enter on a focused button does, and lets React draw. */
async function pressIn(root: FakeElement, phrase: string): Promise<void> {
  const control = elementsIn(root).find((e) => e.nodeName === 'BUTTON' && norm(e.textContent).includes(phrase));
  if (control === undefined) throw new Error(`no button says "${phrase}"`);
  control.focus();
  control.fire('click');
  await settle();
}

describe('Capped open state', () => {
  it('writes nothing to browser storage when Show all is pressed', async () => {
    const page = await openMode(
      { kind: 'working' },
      async () => {
        const { Capped } = await import('../ui/components/Capped');
        return createElement(Capped<string>, {
          items: ['alpha', 'bravo', 'charlie', 'delta'],
          cap: 3,
          children: (shown: string[]) => createElement('ul', null, shown.map((word) => createElement('li', { key: word }, word))),
        });
      },
      T0,
    );
    pages.push(page);

    await pressIn(page.root, 'show all 4');

    expect(localStorage.length).toBe(0);
  });
});

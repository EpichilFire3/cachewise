import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openMode, restoreStorage, type ModePage } from './displayModeRig';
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

    await page.pressSaying('show all 4');

    expect(localStorage.length).toBe(0);
  });
});

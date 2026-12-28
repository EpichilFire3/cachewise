import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PriceFile } from '../core/pricing';
import type { SettingsResponse } from '../server/app';
import { Settings } from '../ui/screens/Settings';
import { removeTempDirs } from './jsonl';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { screenData } from './shellScreens';
import { said } from './statementText';

// Spec e2-tokens-first Behaviour 6 and 7 with ticket #93 Behaviour 2 ("in a table the unit is in the column header and
// not in the cells"): the Settings price table, over one model of its own at $3 input and $15 output per million tokens.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const PRICES: PriceFile = {
  'model-w': { inputPerM: 3, outputPerM: 15, write5mMult: 1.25, write1hMult: 2, readMult: 0.1, checked: '2026-11-30', verified: true },
};

async function settingsMarkup(): Promise<string> {
  const data = (await screenData()).map(([key, value]): [typeof key, unknown] =>
    key.length === 1 && key[0] === 'settings' ? [key, { ...(value as SettingsResponse), prices: PRICES }] : [key, value],
  );
  return renderSeeded(data, createElement(Settings), NOW);
}

describe('Settings price table', () => {
  // A listed price is no estimate, so it has no tilde. Whether it has decimals the spec does not say.
  const rates: { kind: string; price: string; cell: RegExp }[] = [
    { kind: 'input', price: '$3', cell: /(?<![~\d.,])\$3(?:\.00)?(?![\d.,]*\d)/ },
    { kind: 'output', price: '$15', cell: /(?<![~\d.,])\$15(?:\.00)?(?![\d.,]*\d)/ },
  ];

  it.each(rates)('shows the $kind price as $price, its unit left to the header', async ({ cell }) => {
    const row = [...(await settingsMarkup()).matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => said(m[0])).find((r) => r.includes('model-w')) ?? '';

    expect({ row, unit: row.includes('tokens') }).toEqual({ row: expect.stringMatching(cell), unit: false });
  });

  it('says the table holds API prices per million tokens', async () => {
    expect(said(await settingsMarkup())).toContain('api prices per million tokens.');
  });
});

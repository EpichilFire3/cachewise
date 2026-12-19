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

// Spec e2-tokens-first Behaviour 6 and 7: the Settings price table, over one model of its own at $3 input and
// $15 output per million tokens.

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
  const rates: { kind: string; text: string }[] = [
    { kind: 'input', text: '$3 per 1M tokens' },
    { kind: 'output', text: '$15 per 1M tokens' },
  ];

  it.each(rates)('shows the $kind price as $text', async ({ text }) => {
    const row = [...(await settingsMarkup()).matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => said(m[0])).find((r) => r.includes('model-w'));

    expect(row).toContain(text.toLowerCase());
  });

  it('says the table holds API prices per million tokens', async () => {
    expect(said(await settingsMarkup())).toContain('api prices per million tokens.');
  });
});

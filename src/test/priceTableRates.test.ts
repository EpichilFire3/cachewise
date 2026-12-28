import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PriceFile } from '../core/pricing';
import type { SettingsResponse } from '../server/app';
import { Settings } from '../ui/screens/Settings';
import { removeTempDirs } from './jsonl';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { screenData } from './shellScreens';
import { said, tableHeaded } from './statementText';

// Spec ui-declutter-and-cache-actions Behaviour 67 with ticket #93 Behaviour 2 ("in a table the unit is in the column
// header and not in the cells"): the Settings price table, over one model of its own at $3 input and $15 output per million tokens.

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
  it('heads its columns with their units and has no Verified or Checked column', async () => {
    const { headings } = tableHeaded(await settingsMarkup(), /^model$/);

    expect(headings).toEqual(['model', 'input ($ per 1m)', 'output ($ per 1m)', 'write 5 min', 'write 1 h', 'read']);
  });

  // A listed price is no estimate, so it has no tilde. Whether it has decimals or repeats the header's $ the spec does not say.
  const rates: { column: string; shown: string; cell: RegExp }[] = [
    { column: 'input ($ per 1m)', shown: '3', cell: /^\$?3(?:\.00?)?$/ },
    { column: 'output ($ per 1m)', shown: '15', cell: /^\$?15(?:\.00?)?$/ },
    { column: 'write 5 min', shown: '1.25x', cell: /^1\.25x$/ },
  ];

  it.each(rates)('shows $shown under $column', async ({ column, cell }) => {
    const { headings, rows } = tableHeaded(await settingsMarkup(), /^model$/);
    const row = rows.find((cells) => (cells[0] ?? '').startsWith('model-w')) ?? [];

    expect(row[headings.indexOf(column)]).toMatch(cell);
  });

  it('says under the table when the prices were checked and that costs are estimates', async () => {
    expect(said(await settingsMarkup())).toContain('prices last checked 30 nov 2026. costs are estimates.');
  });
});

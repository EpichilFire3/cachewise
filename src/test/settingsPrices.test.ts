import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelPrice, PriceFile } from '../core/pricing';
import { removeTempDirs } from './jsonl';
import { sectionOf, settingsMarkup, visibleMarkup } from './settingsRig';
import { said, tableHeaded } from './statementText';

// Spec ui-declutter-and-cache-actions Behaviour 67: the price table of Settings over the shipped prices, and the lines
// under it. Its headings and one model's figures are in priceTableRates.test.ts. Text is lower case.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

describe('the shipped price table', () => {
  it('writes every multiplier like 1.25x', async () => {
    const { headings, rows } = tableHeaded(await settingsMarkup(), /^model$/);

    const cells = ['write 5 min', 'write 1 h', 'read'].flatMap((column) => rows.map((row) => row[headings.indexOf(column)] ?? 'no cell'));
    expect({ rows: rows.length > 0, others: cells.filter((cell) => !/^\d+(?:\.\d+)?x$/.test(cell)) }).toEqual({ rows: true, others: [] });
  });

  it('reads unverified in no cell', async () => {
    const { rows } = tableHeaded(await settingsMarkup(), /^model$/);

    expect({ rows: rows.length > 0, unverified: rows.flat().filter((cell) => cell.includes('unverified')) }).toEqual({ rows: true, unverified: [] });
  });

  it('has its checked date once, under the table', async () => {
    const markup = visibleMarkup(await settingsMarkup());
    const prices = sectionOf(markup, 'prices');
    const DATE = /\b\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w* \d{4}\b|\b\d{4}-\d{2}-\d{2}\b/g;

    const under = said(prices.slice(prices.lastIndexOf('</table>')));
    expect({ dates: said(markup).match(DATE)?.length, under: /prices last checked \d{1,2} [a-z]{3} \d{4}\. costs are estimates\./.test(under) }).toEqual({ dates: 1, under: true });
  });
});

describe('the line on unconfirmed prices', () => {
  const CONFIRMED: ModelPrice = { inputPerM: 3, outputPerM: 15, write5mMult: 1.25, write1hMult: 2, readMult: 0.1, checked: '2026-11-30', verified: true };
  const UNCONFIRMED: ModelPrice = { ...CONFIRMED, verified: false };

  const rows: { what: string; prices: PriceFile; shown: string; mentions: number }[] = [
    { what: 'only confirmed prices', prices: { 'model-w': CONFIRMED, 'model-z': CONFIRMED }, shown: 'not shown', mentions: 0 },
    { what: 'one unconfirmed price of two', prices: { 'model-w': CONFIRMED, 'model-z': UNCONFIRMED }, shown: 'shown once', mentions: 1 },
  ];

  it.each(rows)('is $shown given $what', async ({ prices, mentions }) => {
    const text = said(sectionOf(await settingsMarkup({ prices }), 'prices'));

    expect({ table: text.includes('model-z'), mentions: text.split('unconfirmed prices give a range of 0.8x to 1.25x, shown on hover.').length - 1 }).toEqual({ table: true, mentions });
  });
});

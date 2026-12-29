import { afterEach, describe, expect, it, vi } from 'vitest';
import { removeTempDirs } from './jsonl';
import { sectionOf, settingsMarkup } from './settingsRig';
import { said } from './statementText';

// Spec ui-declutter-and-cache-actions Addendum 1, Failure 17: "A price date that is not a calendar date is printed as it
// was given, never as text containing "undefined" or "NaN"." The line is the one under the price table (Behaviour 67).
// Text is lower case.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** The Prices section of Settings over one confirmed price checked on this date. */
async function pricesText(checked: string): Promise<string> {
  const price = { inputPerM: 3, outputPerM: 15, write5mMult: 1.25, write1hMult: 2, readMult: 0.1, checked, verified: true };
  return said(sectionOf(await settingsMarkup({ prices: { 'model-w': price } }), 'prices'));
}

describe('a price date that is no calendar date', () => {
  const rows: { checked: string }[] = [
    { checked: 'last week' },
    { checked: '2026-12' },
    { checked: '2026-13-01' },
    { checked: '2026-00-10' },
    { checked: '2026-12-32' },
    { checked: '2026-02-30' },
    { checked: '2026-02-29' },
  ];

  it.each(rows)('is printed as given: $checked', async ({ checked }) => {
    const text = await pricesText(checked);

    expect({ line: text.includes(`prices last checked ${checked}.`), broken: text.match(/undefined|\bnan\b/g) ?? [] }).toEqual({ line: true, broken: [] });
  });
});

describe('a price date that is a calendar date', () => {
  const rows: { checked: string; text: string }[] = [
    { checked: '2026-12-11', text: '11 dec 2026' },
    { checked: '2028-02-29', text: '29 feb 2028' },
  ];

  it.each(rows)('is printed as a day: $checked', async ({ checked, text }) => {
    expect(await pricesText(checked)).toContain(`prices last checked ${text}.`);
  });
});

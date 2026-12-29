import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as live from '../core/live';
import { weekOf } from '../core/week';
import * as conceptRig from './conceptRig';
import { NOW, WAITING } from './shellFixtures';
import { bothSheets } from './theme';

// Spec ui-declutter-and-cache-actions Addendum 1, Technical constraints: "Code that nothing reads after tickets #93 to
// #102 is removed". Only what the bundle names and a run can see is read here; the leftovers that were properties, kinds
// or shapes of a type are the type check's.

describe('the leftovers the constraint lists', () => {
  const rows: { what: string; isThere: () => boolean }[] = [
    { what: 'the history advice of the live core module', isThere: () => 'buildGate' in live },
    { what: "the advice on a live session's card", isThere: () => 'recommendation' in WAITING },
    { what: "the week summary's sessions field", isThere: () => 'sessions' in weekOf([], NOW) },
    { what: 'the line chart', isThere: () => existsSync(fileURLToPath(new URL('../ui/components/LineChart.tsx', import.meta.url))) },
    { what: 'the style rules for reveal', isThere: () => bothSheets.some(({ selectors }) => selectors.some((selector) => /\.reveal(?![\w-])/.test(selector))) },
    { what: 'the slider-drag test helper', isThere: () => 'dragSliderTo' in conceptRig },
  ];

  it.each(rows)('are gone: $what', ({ isThere }) => {
    expect(isThere()).toBe(false);
  });
});

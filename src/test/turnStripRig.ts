import { layoutStrip, stripMarks, type StripMark } from '../core/turnStrip';
import { MIN, times, workingSession } from './replayFixtures';

// Strips whose second row opens with a chosen gap, for turnStripLayout.test.ts and turnStripScreen.test.ts.

/**
 * Two rows: the first is full of marks one minute apart, and one more mark, `gapMs` after the last of them,
 * opens the second. How many marks fill the first row is read from a longer strip of the same marks.
 */
export function openingRow(gapMs: number): StripMark[] {
  const [first, ...rest] = layoutStrip(stripMarks(workingSession(times(250, MIN))));
  if (first === undefined || rest.length === 0) throw new Error('251 marks one minute apart fit in one row');
  return stripMarks(workingSession([...times(first.marks.length - 1, MIN), gapMs]));
}

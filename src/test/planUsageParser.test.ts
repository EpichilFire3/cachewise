import { describe, expect, it } from 'vitest';
import { parsePlanUsage, type UsageLine } from '../core/planUsage';
import { CAPTURE, CONTRIBUTION_NAMES, NO_SESSION_LINE } from './planUsageStandIn';

// Ticket #46, spec Behaviour 41 and the Verification line: the plan usage line parser on the captured
// output of Claude Code 2.1.348 (session, two week lines, contributions dropped), on a reset text that
// breaks the 60-character rule, and on an output with no session line. The order of the lines is not
// stated, so they are compared sorted by label (ledger Ruling 7).

const byLabel = (lines: UsageLine[] | null): UsageLine[] | null =>
  lines === null ? null : [...lines].sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));

/** A one-line output: a session line at 11% whose reset text is `reset`. */
const sessionWithReset = (reset: string): string => `Current session: 11% used · 1h 5m of 5h · resets ${reset}\n`;

describe('plan usage lines', () => {
  it('takes the session line and both week lines from the captured output of Claude Code 2.1.348', () => {
    const lines = parsePlanUsage(CAPTURE);

    expect(byLabel(lines)).toEqual(
      byLabel([
        { label: 'session', percent: 11, reset: 'Dec 16, 7:30pm (Asia/Kolkata)' },
        { label: 'all models', percent: 36, reset: 'Dec 18, 7:30pm (Asia/Kolkata)' },
        { label: 'Fable', percent: 0, reset: 'Dec 18, 7:30pm (Asia/Kolkata)' },
      ]),
    );
  });

  it('keeps no contributions line, skill or subagent name from the captured output', () => {
    const text = JSON.stringify(parsePlanUsage(CAPTURE));

    expect(CONTRIBUTION_NAMES.filter((name) => text.includes(name))).toEqual([]);
  });

  it('reads no plan usage from an output with no session line', () => {
    expect(parsePlanUsage(NO_SESSION_LINE)).toBeNull();
  });

  it('takes the session line alone from an output with no week line', () => {
    const lines = parsePlanUsage('Current session: 11% used · 1h 5m of 5h · resets Dec 16, 7:30pm (Asia/Kolkata)\n');

    expect(lines).toEqual([{ label: 'session', percent: 11, reset: 'Dec 16, 7:30pm (Asia/Kolkata)' }]);
  });
});

// Behaviour 41: "The reset text is kept only when it is at most 60 characters of letters, digits, spaces
// and `, : ( ) / _ -`; otherwise the line shows "reset time not read"" (a null reset, as UsageLine says).
describe('reset text rule', () => {
  // 29 characters of the capture's reset text, a space, and 30 letters: 60 in all.
  const RESET_60 = 'Dec 16, 7:30pm (Asia/Kolkata) abcdefghijabcdefghijabcdefghij';

  it('keeps a reset text of exactly 60 allowed characters', () => {
    expect(parsePlanUsage(sessionWithReset(RESET_60))).toEqual([{ label: 'session', percent: 11, reset: RESET_60 }]);
  });

  it('reads no reset text from one of 61 characters', () => {
    expect(parsePlanUsage(sessionWithReset(`${RESET_60}k`))).toEqual([{ label: 'session', percent: 11, reset: null }]);
  });

  it('keeps a reset text using every allowed punctuation mark', () => {
    const reset = 'Mon_1, 7:30 (UTC/x) - y';

    expect(parsePlanUsage(sessionWithReset(reset))).toEqual([{ label: 'session', percent: 11, reset }]);
  });

  const others: { name: string; reset: string }[] = [
    { name: 'a period', reset: 'Dec 16. 7:30pm (Asia/Kolkata)' },
    { name: 'an HTML tag', reset: 'Dec 16, <b>7:30pm</b>' },
    { name: 'a semicolon and a tilde', reset: 'Dec 16, 7:30pm; rm -rf ~' },
    { name: 'a quote', reset: "Dec 16, 7:30pm 'local'" },
    { name: 'a percent sign', reset: 'Dec 16, 7:30pm %s' },
    { name: 'a zero-width space', reset: 'Dec 16,​ 7:30pm (Asia/Kolkata)' },
  ];

  it.each(others)('reads no reset text holding $name', ({ reset }) => {
    expect(parsePlanUsage(sessionWithReset(reset))).toEqual([{ label: 'session', percent: 11, reset: null }]);
  });
});

import { describe, expect, it } from 'vitest';
import { parseTranscript } from '../core/transcript';
import { assistant, humanPrompt, jsonl, SEC, T0 } from './jsonl';

// Ticket #17 AC1: a transcript line that is valid JSON but not an object is counted as skipped,
// exactly like a line that is not JSON at all. Ruling 1: 0, true and an array holding an entry
// are in the same class as the four the ticket names.

const nonObjectRows: { name: string; line: string }[] = [
  { name: 'null', line: 'null' },
  { name: 'number 42', line: '42' },
  { name: 'number 0', line: '0' },
  { name: 'string', line: '"text"' },
  { name: 'empty array', line: '[]' },
  { name: 'boolean true', line: 'true' },
];

/** Two ordinary entries with the given line between them. */
function around(line: string): string {
  return jsonl(humanPrompt(T0), line, assistant({ id: 'msg_1', at: T0 + SEC }));
}

/** The four lines AC1 names, among three ordinary entries. */
const fourAmongOrdinary = jsonl(
  humanPrompt(T0),
  'null',
  assistant({ id: 'msg_1', at: T0 + SEC }),
  '42',
  '"text"',
  '[]',
  assistant({ id: 'msg_2', at: T0 + 2 * SEC, stop: 'end_turn' }),
);

describe('parseTranscript lines that are JSON but not an object', () => {
  it.each(nonObjectRows)('counts a $name line as skipped', ({ line }) => {
    const parsed = parseTranscript(around(line));

    expect(parsed.counts.skipped).toBe(1);
  });

  it.each(nonObjectRows)('does not count a $name line as read', ({ line }) => {
    const parsed = parseTranscript(around(line));

    expect(parsed.counts.linesRead).toBe(2);
  });

  it('counts four non-object lines among ordinary entries as four skipped lines', () => {
    const parsed = parseTranscript(fourAmongOrdinary);

    expect(parsed.counts.skipped).toBe(4);
  });

  it('reads the requests around non-object lines', () => {
    const parsed = parseTranscript(fourAmongOrdinary);

    expect(parsed.requests.map((r) => r.ts).sort((a, b) => a - b)).toEqual([T0 + SEC, T0 + 2 * SEC]);
  });

  it('reads the human prompt before non-object lines', () => {
    const parsed = parseTranscript(fourAmongOrdinary);

    expect(parsed.prompts).toEqual([{ ts: T0, cls: 'human' }]);
  });

  it('does not read a request wrapped in an array line', () => {
    const wrapped = `[${assistant({ id: 'msg_wrapped', at: T0 + 5 * SEC })}]`;
    const parsed = parseTranscript(around(wrapped));

    expect(parsed.requests.map((r) => r.ts)).toEqual([T0 + SEC]);
  });
});

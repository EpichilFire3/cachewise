import { describe, expect, it } from 'vitest';
import { readCommand } from '../server/config';

// Ticket #53, spec Behaviour 24: `cachewise --demo` serves the demo data and combines with `--port`.
// Options are read left to right, so a fault after --demo is still the one named (commandLine.test.ts).

describe('readCommand with --demo', () => {
  it('runs the server on demo data for --demo', () => {
    expect(readCommand(['--demo'])).toEqual({ kind: 'run', demo: true });
  });

  const withPort: { name: string; argv: string[] }[] = [
    { name: '--demo before --port', argv: ['--demo', '--port', '5001'] },
    { name: '--demo after --port', argv: ['--port', '5001', '--demo'] },
  ];

  it.each(withPort)('runs the demo on port 5001 for $name', ({ argv }) => {
    expect(readCommand(argv)).toEqual({ kind: 'run', port: 5001, demo: true });
  });

  it('refuses the option --DEMO with an error naming it', () => {
    expect(readCommand(['--DEMO'])).toEqual({ kind: 'error', message: expect.stringContaining('--DEMO') as unknown });
  });

  const faults: { name: string; argv: string[]; value: string }[] = [
    { name: 'an unknown option', argv: ['--demo', '--bogus'], value: '--bogus' },
    { name: 'a --port value over 65535', argv: ['--demo', '--port', '65536'], value: '65536' },
  ];

  it.each(faults)('refuses $name after --demo with an error naming it', ({ argv, value }) => {
    expect(readCommand(argv)).toEqual({ kind: 'error', message: expect.stringContaining(value) as unknown });
  });
});

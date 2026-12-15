import { describe, expect, it } from 'vitest';
import { readCommand } from '../server/config';

// Ticket #41, spec Behaviour 3 and Failure 31: what the cachewise command line asks for. `--port <n>`
// serves on port n, `--help` and `--version` ask for the help text and the version; the log and home
// folders are set only by their environment variables, so no option sets them. An unknown option, or a
// `--port` value that is not an integer from 1 to 65535, is an error naming the value. The printing and
// exit codes are main.ts's and have no harness (ledger matrix, partial rows).

describe('readCommand', () => {
  it('runs the server with no port of its own when no option is given', () => {
    expect(readCommand([])).toEqual({ kind: 'run' });
  });

  const ports: { value: string; port: number }[] = [
    { value: '1', port: 1 },
    { value: '5001', port: 5001 },
    { value: '65535', port: 65535 },
  ];

  it.each(ports)('runs the server on port $port for --port $value', ({ value, port }) => {
    expect(readCommand(['--port', value])).toEqual({ kind: 'run', port });
  });

  it('asks for help for --help', () => {
    expect(readCommand(['--help'])).toEqual({ kind: 'help' });
  });

  it('asks for the version for --version', () => {
    expect(readCommand(['--version'])).toEqual({ kind: 'version' });
  });

  const badPorts: { name: string; value: string }[] = [
    { name: 'zero, one below the range', value: '0' },
    { name: 'one above the range', value: '65536' },
    { name: 'a negative number', value: '-1' },
    { name: 'a decimal', value: '1.5' },
    { name: 'a word', value: 'abc' },
    { name: 'digits followed by letters', value: '80abc' },
    { name: 'an empty value', value: '' },
  ];

  it.each(badPorts)('refuses --port $value with an error naming the value ($name)', ({ value }) => {
    expect(readCommand(['--port', value])).toEqual({ kind: 'error', message: expect.stringContaining(value) as unknown });
  });

  it('refuses --port with no value', () => {
    expect(readCommand(['--port']).kind).toBe('error');
  });

  const unknown: { name: string; argv: string[]; option: string }[] = [
    { name: 'an option that does not exist', argv: ['--bogus'], option: '--bogus' },
    { name: 'the port option in the wrong case', argv: ['--PORT', '5001'], option: '--PORT' },
    { name: 'a log folder option, which only CACHEWISE_LOG_DIR sets', argv: ['--log-dir', '/data/logs'], option: '--log-dir' },
    { name: 'a home folder option, which only CACHEWISE_HOME sets', argv: ['--home', '/data/home'], option: '--home' },
  ];

  it.each(unknown)('refuses the option $option with an error naming it ($name)', ({ argv, option }) => {
    expect(readCommand(argv)).toEqual({ kind: 'error', message: expect.stringContaining(option) as unknown });
  });
});

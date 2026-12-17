import { homedir } from 'node:os';
import { join } from 'node:path';

export interface Config {
  port: number;
  logDir: string;
  homeDir: string;
  /** Set by `--demo`: the folders are the demo's own temp folders, and the live side runs on made-up data (spec Behaviour 24 to 26). */
  demo?: true;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.CACHEWISE_PORT ?? 4178),
    logDir: env.CACHEWISE_LOG_DIR ?? join(homedir(), '.claude', 'projects'),
    homeDir: env.CACHEWISE_HOME ?? join(homedir(), '.cachewise'),
  };
}

/** What the command line asks for; `error` carries the message that names the offending value. */
export type Command = { kind: 'run'; port?: number; demo?: true } | { kind: 'help' } | { kind: 'version' } | { kind: 'error'; message: string };

/** Options are read left to right, so the first fault is the one named. */
export function readCommand(argv: string[]): Command {
  let port: number | undefined;
  let demo: true | undefined;
  for (let i = 0; i < argv.length; i++) {
    const [name = '', inline] = (argv[i] ?? '').split(/=(.*)/s);
    if (name === '--help') return { kind: 'help' };
    if (name === '--version') return { kind: 'version' };
    if (name === '--demo' && inline === undefined) {
      demo = true;
      continue;
    }
    if (name !== '--port') return { kind: 'error', message: `unknown option "${argv[i]}"` };
    const value = inline ?? argv[++i];
    port = Number(value);
    if (value === undefined || !/^\d+$/.test(value) || port < 1 || port > 65535) {
      return { kind: 'error', message: `"${value ?? ''}" is not a port: --port takes an integer from 1 to 65535` };
    }
  }
  return { kind: 'run', port, demo };
}

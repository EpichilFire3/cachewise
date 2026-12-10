import { homedir } from 'node:os';
import { join } from 'node:path';

export interface Config {
  port: number;
  logDir: string;
  homeDir: string;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.CACHEWISE_PORT ?? 4178),
    logDir: env.CACHEWISE_LOG_DIR ?? join(homedir(), '.claude', 'projects'),
    homeDir: env.CACHEWISE_HOME ?? join(homedir(), '.cachewise'),
  };
}

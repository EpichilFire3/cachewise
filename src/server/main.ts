#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import pkg from '../../package.json';
import { readCommand, readConfig } from './config';
import { runPowerShell } from './powershell';
import { startServer } from './start';

const HELP = `Usage: cachewise [options]

Options:
  --port <n>   serve on port n (1 to 65535), overriding CACHEWISE_PORT
  --help       print this text and exit
  --version    print the version and exit

Environment:
  CACHEWISE_PORT     port to serve on (default 4178)
  CACHEWISE_LOG_DIR  Claude Code log folder to read (default ~/.claude/projects)
  CACHEWISE_HOME     folder cachewise writes in (default ~/.cachewise)`;

const command = readCommand(process.argv.slice(2));
if (command.kind === 'help') console.log(HELP);
else if (command.kind === 'version') console.log(pkg.version);
else if (command.kind === 'error') {
  console.error(`cachewise: ${command.message}\n\n${HELP}`);
  process.exitCode = 1;
} else {
  const config = readConfig();
  if (command.port !== undefined) config.port = command.port;
  // From src/server (npm start) and from dist/server (the installed command) alike, dist/ui is two folders up and then dist/ui.
  const uiDir = fileURLToPath(new URL('../../dist/ui', import.meta.url));
  try {
    const running = await startServer(config, uiDir, runPowerShell);
    console.log(`cachewise on http://127.0.0.1:${running.port}\nlogs: ${config.logDir}\nhome: ${config.homeDir}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    console.error(`cachewise: port ${config.port} is already in use. Choose another with --port <n> or CACHEWISE_PORT=<n>.`);
    process.exitCode = 1;
  }
}

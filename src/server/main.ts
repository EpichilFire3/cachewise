#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import pkg from '../../package.json';
import { readCommand, readConfig } from './config';
import { DemoFolderError, prepareDemo } from './demo';
import { runPowerShell } from './powershell';
import { startServer } from './start';

const HELP = `Usage: cachewise [options]

Options:
  --port <n>   serve on port n (1 to 65535), overriding CACHEWISE_PORT
  --demo       serve made-up demo data from new temp folders, ignoring CACHEWISE_LOG_DIR and CACHEWISE_HOME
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
  if (command.demo) {
    try {
      const { logDir, homeDir } = await prepareDemo();
      Object.assign(config, { logDir, homeDir, demo: true });
    } catch (error) {
      if (!(error instanceof DemoFolderError)) throw error;
      console.error(`cachewise: ${error.message}: ${(error.cause as Error).message}`);
      process.exit(1);
    }
  }
  if (command.port !== undefined) config.port = command.port;
  // From src/server (npm start) and from dist/server (the installed command) alike, dist/ui is two folders up and then dist/ui.
  const uiDir = fileURLToPath(new URL('../../dist/ui', import.meta.url));
  try {
    // The demo starts no process, so it gets no PowerShell step: Windows notifications are unavailable and Settings reads that as such.
    const running = await startServer(config, uiDir, command.demo ? undefined : runPowerShell);
    console.log(`cachewise on http://127.0.0.1:${running.port}\nlogs: ${config.logDir}\nhome: ${config.homeDir}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    console.error(`cachewise: port ${config.port} is already in use. Choose another with --port <n> or CACHEWISE_PORT=<n>.`);
    process.exitCode = 1;
  }
}

import { fileURLToPath } from 'node:url';
import { readConfig } from './config';
import { runPowerShell } from './powershell';
import { startServer } from './start';

const config = readConfig();
const uiDir = fileURLToPath(new URL('../../dist/ui', import.meta.url));
const running = await startServer(config, uiDir, runPowerShell);
console.log(`cachewise on http://127.0.0.1:${running.port} (logs: ${config.logDir})`);

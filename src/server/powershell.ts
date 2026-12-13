import { spawn } from 'node:child_process';
import type { RunPowerShell } from './windowsNotify';

/**
 * Starts Windows PowerShell 5.1 from the server, which on WSL is `powershell.exe` through the Windows interop. The script goes by
 * -EncodedCommand, constant text only; the data goes on standard input. Only the commands wire this in: the test suite never does.
 */
export const runPowerShell: RunPowerShell = (script, input, signal) =>
  new Promise((resolve, reject) => {
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
    const child = spawn('powershell.exe', args, { signal, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.once('error', reject);
    child.once('close', (code) => resolve({ code: code ?? 1, stdout }));
    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
  });

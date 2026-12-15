import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { focusUrl, sessionFragment, sessionOrigin } from '../core/focus';
import type { SessionView } from '../core/sessions';

const HELPER_PREFIX = 'epichilfire3.claude-session-focus-';

/** VS Code's server under WSL keeps its extensions in the first folder, VS Code on native Windows in the second. */
const EXTENSION_FOLDERS = [['.vscode-server', 'extensions'], ['.vscode', 'extensions']];

/** The helper is installed when either extensions folder on this machine has a folder of its name; any failure to look reads as not installed. */
async function isHelperInstalled(): Promise<boolean> {
  const lists = await Promise.all(EXTENSION_FOLDERS.map((folder) => readdir(join(homedir(), ...folder)).catch(() => [] as string[])));
  return lists.some((names) => names.some((name) => name.toLowerCase().startsWith(HELPER_PREFIX)));
}

/** A session's detail page here. */
export const detailUrl = (sessionId: string, port: number): string => `http://127.0.0.1:${port}/${sessionFragment(sessionId)}`;

/**
 * Where a click on the session's Windows notification goes (Behaviour 20): the session in VS Code when its transcript says the
 * extension started it and the helper is installed, else its detail page here. The folder is read now and goes nowhere but the address.
 */
export async function clickTarget(session: SessionView, logDir: string, port: number): Promise<string> {
  const detail = detailUrl(session.id, port);
  try {
    const [text, installed] = await Promise.all([readFile(join(logDir, session.project, `${session.id}.jsonl`), 'utf8'), isHelperInstalled()]);
    const { folder, isVsCode } = sessionOrigin(text);
    return isVsCode && installed && folder ? focusUrl(session.id, folder) : detail;
  } catch {
    return detail;
  }
}

import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { focusUrl, sessionOrigin } from '../core/focus';
import type { SessionView } from '../core/sessions';
import { routeFragment } from '../ui/lib/route';

const HELPER_PREFIX = 'epichilfire3.claude-session-focus-';

/** The helper is installed when VS Code's server on this machine has an extension folder of its name; any failure to look reads as not installed. */
async function isHelperInstalled(): Promise<boolean> {
  const names = await readdir(join(homedir(), '.vscode-server', 'extensions')).catch(() => [] as string[]);
  return names.some((name) => name.toLowerCase().startsWith(HELPER_PREFIX));
}

/**
 * Where a click on the session's Windows notification goes (Behaviour 20): the session in VS Code when its transcript says the
 * extension started it and the helper is installed, else its detail page here. The folder is read now and goes nowhere but the address.
 */
export async function clickTarget(session: SessionView, logDir: string, port: number): Promise<string> {
  const detail = `http://127.0.0.1:${port}/${routeFragment({ name: 'session', id: session.id })}`;
  try {
    const [text, installed] = await Promise.all([readFile(join(logDir, session.project, `${session.id}.jsonl`), 'utf8'), isHelperInstalled()]);
    const { folder, isVsCode } = sessionOrigin(text);
    return isVsCode && installed && folder ? focusUrl(session.id, folder) : detail;
  } catch {
    return detail;
  }
}

import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

// What a session's transcript and VS Code's server on this machine say about where the session was started,
// in the shapes of ticket #28's Externals: `cwd` and `entrypoint` on a transcript entry, and the helper as
// a folder among the installed extensions.

/** A copy of a transcript line carrying the given fields as well. */
export function withOrigin(line: string, fields: Record<string, unknown>): string {
  return JSON.stringify({ ...(JSON.parse(line) as Record<string, unknown>), ...fields });
}

/** The user home's VS Code folders whose extensions folder holds the helper: WSL's VS Code server, and VS Code on Windows (ticket #41, Behaviour 9). */
export const VSCODE_SERVER = '.vscode-server';
export const VSCODE_WINDOWS = '.vscode';

/** Creates an extension folder of this name under the extensions folder of the user's VS Code folder, the VS Code server's unless another is given. */
export async function installExtension(userHome: string, folderName: string, vscodeFolder: string = VSCODE_SERVER): Promise<void> {
  await mkdir(join(userHome, vscodeFolder, 'extensions', folderName), { recursive: true });
}

export const HELPER = 'epichilfire3.claude-session-focus-0.1.0';

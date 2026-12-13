import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

// What a session's transcript and VS Code's server on this machine say about where the session was started,
// in the shapes of ticket #28's Externals: `cwd` and `entrypoint` on a transcript entry, and the helper as
// a folder among the installed extensions.

/** A copy of a transcript line carrying the given fields as well. */
export function withOrigin(line: string, fields: Record<string, unknown>): string {
  return JSON.stringify({ ...(JSON.parse(line) as Record<string, unknown>), ...fields });
}

/** Creates an extension folder of this name under the user's VS Code server folder. */
export async function installExtension(userHome: string, folderName: string): Promise<void> {
  await mkdir(join(userHome, '.vscode-server', 'extensions', folderName), { recursive: true });
}

export const HELPER = 'epichilfire3.claude-session-focus-0.1.0';

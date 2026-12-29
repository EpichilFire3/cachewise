import { chmod } from 'node:fs/promises';
import { join } from 'node:path';

/** The parse cache is derived from the Claude Code log folder, which is 0700, so the home folder and its files are private to the user as well. */
export const DIR_MODE = 0o700;
export const FILE_MODE = 0o600;

export const HOME_FILES = { parseCache: 'parse-cache.json', settings: 'settings.json', hookLog: 'hook-log.jsonl', marks: 'marks.json' } as const;

/**
 * Narrows a folder and files an earlier version created with the default mask. Only the files the server writes are touched, because
 * CACHEWISE_HOME may be a folder that holds other files (a user's prices.json) whose modes are not ours to change.
 */
export async function narrowHomeFolder(homeDir: string): Promise<void> {
  const paths = [homeDir, ...Object.values(HOME_FILES).flatMap((name) => [join(homeDir, name), join(homeDir, `${name}.tmp`)])];
  await Promise.all(
    paths.map((path) =>
      chmod(path, path === homeDir ? DIR_MODE : FILE_MODE).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      }),
    ),
  );
}

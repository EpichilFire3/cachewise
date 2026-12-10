import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PARSER_VERSION, type ParsedFile } from '../core/transcript';

interface CacheEntry {
  mtimeMs: number;
  parsed: ParsedFile;
}

export type ParseCache = Record<string, CacheEntry>;

const FILE = 'parse-cache.json';

/** An unreadable or corrupt cache is discarded, never fatal: the files are simply read again. */
export async function loadParseCache(homeDir: string): Promise<ParseCache> {
  try {
    const data: unknown = JSON.parse(await readFile(join(homeDir, FILE), 'utf8'));
    return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as ParseCache) : {};
  } catch {
    return {};
  }
}

export function lookup(cache: ParseCache, path: string, mtimeMs: number): ParsedFile | null {
  const hit = cache[path];
  const isCurrent = hit?.mtimeMs === mtimeMs && hit.parsed?.parserVersion === PARSER_VERSION && Array.isArray(hit.parsed.requests);
  return isCurrent ? hit.parsed : null;
}

export async function saveParseCache(homeDir: string, cache: ParseCache): Promise<void> {
  await mkdir(homeDir, { recursive: true });
  const target = join(homeDir, FILE);
  await writeFile(`${target}.tmp`, JSON.stringify(cache));
  await rename(`${target}.tmp`, target);
}

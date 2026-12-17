import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PARSER_VERSION, type ParsedFile } from '../core/transcript';
import { DIR_MODE, FILE_MODE, HOME_FILES } from './homeFolder';

interface CacheEntry {
  mtimeMs: number;
  parsed: ParsedFile;
}

export type ParseCache = Record<string, CacheEntry>;

const FILE = HOME_FILES.parseCache;

/** An unreadable or corrupt cache file is discarded, never fatal: the files are simply read again. */
export async function loadParseCache(homeDir: string): Promise<ParseCache> {
  try {
    const data: unknown = JSON.parse(await readFile(join(homeDir, FILE), 'utf8'));
    return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as ParseCache) : {};
  } catch {
    return {};
  }
}

const COUNT_KEYS = ['linesRead', 'skipped', 'otherUser', 'orphanNotifications', 'unsplitWrites'];

/** Whether a cached value has every field of ParsedFile with the right type; the file is foreign data until it does. */
function isParsedFile(v: unknown): v is ParsedFile {
  if (typeof v !== 'object' || v === null) return false;
  const p = v as Record<string, unknown>;
  const counts = p.counts as Record<string, unknown> | null | undefined;
  return (
    p.parserVersion === PARSER_VERSION &&
    typeof p.lastTs === 'number' &&
    (p.firstTs === null || typeof p.firstTs === 'number') &&
    (p.customTitle === null || typeof p.customTitle === 'string') &&
    (p.generatedTitle === null || typeof p.generatedTitle === 'string') &&
    (p.forkedFrom === null || typeof p.forkedFrom === 'string') &&
    Array.isArray(p.cwds) &&
    Array.isArray(p.requests) &&
    Array.isArray(p.prompts) &&
    Array.isArray(p.scheduleCalls) &&
    Array.isArray(p.tasks) &&
    typeof counts === 'object' &&
    counts !== null &&
    COUNT_KEYS.every((k) => typeof counts[k] === 'number')
  );
}

/** A hit needs the same mtime and a whole ParsedFile of this parser version; any other entry is a miss. */
export function lookup(cache: ParseCache, path: string, mtimeMs: number): ParsedFile | null {
  const hit: unknown = cache[path];
  if (typeof hit !== 'object' || hit === null) return null;
  const entry = hit as Record<string, unknown>;
  return entry.mtimeMs === mtimeMs && isParsedFile(entry.parsed) ? entry.parsed : null;
}

export async function saveParseCache(homeDir: string, cache: ParseCache): Promise<void> {
  await mkdir(homeDir, { recursive: true, mode: DIR_MODE });
  const target = join(homeDir, FILE);
  await writeFile(`${target}.tmp`, JSON.stringify(cache), { mode: FILE_MODE });
  await rename(`${target}.tmp`, target);
}

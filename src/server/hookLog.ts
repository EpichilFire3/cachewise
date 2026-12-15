import { appendFileSync, mkdirSync } from 'node:fs';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HookRecord } from '../core/live';
import { DIR_MODE, FILE_MODE, HOME_FILES } from './homeFolder';

const FILE = HOME_FILES.hookLog;
const KINDS = ['fired', 'cancelled', 'missed'];

function isRecord(v: unknown): v is HookRecord {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.kind === 'string' &&
    KINDS.includes(r.kind) &&
    typeof r.sessionId === 'string' &&
    typeof r.awayStart === 'number' &&
    typeof r.dueAt === 'number' &&
    typeof r.at === 'number'
  );
}

/** One record per line; a line that is not a record, such as a half-written last one, is left out. */
export async function loadHookLog(homeDir: string): Promise<HookRecord[]> {
  const text = await readFile(join(homeDir, FILE), 'utf8').catch(() => '');
  return text.split('\n').flatMap((line): HookRecord[] => {
    try {
      const parsed: unknown = JSON.parse(line);
      return isRecord(parsed) ? [parsed] : [];
    } catch {
      return [];
    }
  });
}

export async function appendHookRecord(homeDir: string, record: HookRecord): Promise<void> {
  await mkdir(homeDir, { recursive: true, mode: DIR_MODE });
  await appendFile(join(homeDir, FILE), `${JSON.stringify(record)}\n`, { mode: FILE_MODE });
}

/** For a server stop, where the record has to be in the log before the process can end. */
export function appendHookRecordSync(homeDir: string, record: HookRecord): void {
  mkdirSync(homeDir, { recursive: true, mode: DIR_MODE });
  appendFileSync(join(homeDir, FILE), `${JSON.stringify(record)}\n`, { mode: FILE_MODE });
}

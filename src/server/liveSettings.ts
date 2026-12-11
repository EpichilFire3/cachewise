import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isMinutes } from '../core/live';
import { DIR_MODE, FILE_MODE, HOME_FILES } from './homeFolder';

export interface LiveSettings {
  /** Claude Code hook events make the watcher read early; file watching is always on. */
  hookRoute: boolean;
  notifyOn: boolean;
  notifyMinutes: number;
  /** A gap whose notify, under the current N, came due before this gets none: the moment the hook was switched on or N last changed (Behaviour 30). */
  notifyOnSince: number;
}

export type SettingsPatch = Partial<Pick<LiveSettings, 'hookRoute' | 'notifyOn' | 'notifyMinutes'>>;

const FILE = HOME_FILES.settings;

const DEFAULTS: LiveSettings = { hookRoute: false, notifyOn: false, notifyMinutes: 10, notifyOnSince: 0 };

/** The settings file is foreign data: a field of the wrong type falls back to its default, a corrupt file to all of them. */
export async function loadSettings(homeDir: string): Promise<LiveSettings> {
  let data: unknown;
  try {
    data = JSON.parse(await readFile(join(homeDir, FILE), 'utf8'));
  } catch {
    return DEFAULTS;
  }
  if (typeof data !== 'object' || data === null) return DEFAULTS;
  const d = data as Record<string, unknown>;
  return {
    hookRoute: typeof d.hookRoute === 'boolean' ? d.hookRoute : DEFAULTS.hookRoute,
    notifyOn: typeof d.notifyOn === 'boolean' ? d.notifyOn : DEFAULTS.notifyOn,
    notifyMinutes: isMinutes(d.notifyMinutes) ? d.notifyMinutes : DEFAULTS.notifyMinutes,
    notifyOnSince: typeof d.notifyOnSince === 'number' ? d.notifyOnSince : DEFAULTS.notifyOnSince,
  };
}

/** A request body from the tab, parsed at the edge: null when it is not an object of the settings fields. */
export function parsePatch(body: unknown): SettingsPatch | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const patch: SettingsPatch = {};
  if (b.hookRoute !== undefined) {
    if (typeof b.hookRoute !== 'boolean') return null;
    patch.hookRoute = b.hookRoute;
  }
  if (b.notifyOn !== undefined) {
    if (typeof b.notifyOn !== 'boolean') return null;
    patch.notifyOn = b.notifyOn;
  }
  if (b.notifyMinutes !== undefined) {
    if (!isMinutes(b.notifyMinutes)) return null;
    patch.notifyMinutes = b.notifyMinutes;
  }
  return patch;
}

export async function saveSettings(homeDir: string, settings: LiveSettings): Promise<void> {
  await mkdir(homeDir, { recursive: true, mode: DIR_MODE });
  const target = join(homeDir, FILE);
  await writeFile(`${target}.tmp`, JSON.stringify(settings), { mode: FILE_MODE });
  await rename(`${target}.tmp`, target);
}

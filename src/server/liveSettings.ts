import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface LiveSettings {
  /** Claude Code hook events make the watcher read early; file watching is always on. */
  hookRoute: boolean;
  notifyOn: boolean;
  notifyMinutes: number;
  /** When the notify hook was last switched on or its N changed: a gap whose notify came due earlier gets none (Behaviour 30). */
  notifyOnSince: number;
}

export type SettingsPatch = Partial<Pick<LiveSettings, 'hookRoute' | 'notifyOn' | 'notifyMinutes'>>;

const FILE = 'settings.json';
const MAX_MINUTES = 24 * 60;

const DEFAULTS: LiveSettings = { hookRoute: false, notifyOn: false, notifyMinutes: 10, notifyOnSince: 0 };

const isMinutes = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_MINUTES;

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
  await mkdir(homeDir, { recursive: true });
  const target = join(homeDir, FILE);
  await writeFile(`${target}.tmp`, JSON.stringify(settings));
  await rename(`${target}.tmp`, target);
}

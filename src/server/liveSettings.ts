import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DEFAULT_MINUTES, isMinutes } from '../core/hook';
import { CHANNELS, type Channel } from '../core/live';
import { DIR_MODE, FILE_MODE, HOME_FILES } from './homeFolder';

export interface LiveSettings {
  /** Claude Code hook events make the watcher read early; file watching is always on. */
  hookRoute: boolean;
  notifyOn: boolean;
  /** M: minutes before the cache goes cold that the hook fires. A saved N of milestone 2 sits under another key and is ignored (Behaviour 30). */
  notifyBeforeMinutes: number;
  /** Where a fired notify goes first; the other channel takes it when this one cannot deliver (Behaviour 14, 15). */
  notifyChannel: Channel;
  /** A new request that rewrites at least 20,000 tokens for a cause other than expiry or compaction sends a rewrite alert. */
  rewriteAlerts: boolean;
  /** A gap whose notify, under the current M, came due before this gets none: the moment the hook was switched on or M last changed (Behaviour 5). */
  notifyOnSince: number;
}

export type SettingsPatch = Partial<Pick<LiveSettings, 'hookRoute' | 'notifyOn' | 'notifyBeforeMinutes' | 'notifyChannel' | 'rewriteAlerts'>>;

const FILE = HOME_FILES.settings;

const DEFAULTS: LiveSettings = { hookRoute: false, notifyOn: false, notifyBeforeMinutes: DEFAULT_MINUTES, notifyChannel: 'browser', rewriteAlerts: true, notifyOnSince: 0 };

const isChannel = (v: unknown): v is Channel => CHANNELS.some((channel) => channel === v);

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
    notifyBeforeMinutes: isMinutes(d.notifyBeforeMinutes) ? d.notifyBeforeMinutes : DEFAULTS.notifyBeforeMinutes,
    notifyChannel: isChannel(d.notifyChannel) ? d.notifyChannel : DEFAULTS.notifyChannel,
    rewriteAlerts: typeof d.rewriteAlerts === 'boolean' ? d.rewriteAlerts : DEFAULTS.rewriteAlerts,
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
  if (b.notifyBeforeMinutes !== undefined) {
    if (!isMinutes(b.notifyBeforeMinutes)) return null;
    patch.notifyBeforeMinutes = b.notifyBeforeMinutes;
  }
  if (b.notifyChannel !== undefined) {
    if (!isChannel(b.notifyChannel)) return null;
    patch.notifyChannel = b.notifyChannel;
  }
  if (b.rewriteAlerts !== undefined) {
    if (typeof b.rewriteAlerts !== 'boolean') return null;
    patch.rewriteAlerts = b.rewriteAlerts;
  }
  return patch;
}

export async function saveSettings(homeDir: string, settings: LiveSettings): Promise<void> {
  await mkdir(homeDir, { recursive: true, mode: DIR_MODE });
  const target = join(homeDir, FILE);
  await writeFile(`${target}.tmp`, JSON.stringify(settings), { mode: FILE_MODE });
  await rename(`${target}.tmp`, target);
}

import { MINUTE } from '../../core/keepWarm';
import type { Zone, ZoneAction } from '../../core/replayCharts';
import { formatDuration } from '../../core/wording';

// These words live in core/wording, shared with the server's rewrite alert; the screens and their tests import them from here.
export { causeLabel, formatCountdown, formatTokens, runName } from '../../core/wording';

/** What each zone of the replay says to do, in full and in the few letters that fit a zone's width. */
export const ZONE_NAMES: Record<ZoneAction, string> = {
  nothing: 'Do nothing, it is still warm',
  cold: 'Let it go cold',
  oneHour: 'Be on the 1-hour window',
  pings: 'Pings (cachewise sends none)',
};
export const ZONE_SHORT: Record<ZoneAction, string> = { nothing: 'Do nothing', cold: 'Let it go cold', oneHour: '1-hour window', pings: 'Pings' };

/** The lengths a zone holds: its last length is in it and its first is not. */
export const zoneRange = (z: Pick<Zone, 'fromMin' | 'toMin'>): string =>
  z.fromMin === 0 ? `up to ${formatMinutes(z.toMin)}` : `over ${formatMinutes(z.fromMin)}, up to ${formatMinutes(z.toMin)}`;

/** A length of time given in minutes, as formatDuration reads it. */
export const formatMinutes = (m: number): string => formatDuration(m * MINUTE);

/** What both exposure figures on Live qualify themselves with: a model switch or a tools change only costs when it rewrites the cache. */
export const EXPOSURE_NOTE = 'holds only if the change rewrites the cache; adding deferred MCP tools does not';

/** What a compaction rewrite says wherever it is shown, alone or counted in a total (Behaviour 13). */
export const COMPACTION_NOTE = "the compaction's own call is not in the log, so not in the cost; each row stands for the first request after a compaction";

import { MINUTE } from '../../core/keepWarm';
import { formatDuration } from '../../core/wording';

// These words live in core/wording, shared with the server's rewrite alert; the screens and their tests import them from here.
export { causeLabel, formatCountdown, formatTokens, runName } from '../../core/wording';

/** A length of time given in minutes, as formatDuration reads it. */
export const formatMinutes = (m: number): string => formatDuration(m * MINUTE);

/** What both exposure figures on Live qualify themselves with: a model switch or a tools change only costs when it rewrites the cache. */
export const EXPOSURE_NOTE = 'holds only if the change rewrites the cache; adding deferred MCP tools does not';

/** What a compaction rewrite says wherever it is shown, alone or counted in a total (Behaviour 13). */
export const COMPACTION_NOTE = "the compaction's own call is not in the log, so not in the cost; each row stands for the first request after a compaction";

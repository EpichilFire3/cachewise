import type { LeftBehind, LeftBehindRow } from '../core/leftBehind';
import type { ReplayResult } from '../core/replay';
import type { ReplayResponse } from '../server/app';

// The What-if answer as the server sends it: "The two rows and their total travel with the What-if answer" (spec
// ui-declutter-and-cache-actions, Data flow; Behaviour 63). Type imports only, so any rig can use it.

const NOTHING: LeftBehindRow = { count: 0, tokens: 0, heldMs: 0 };

const NOTHING_LEFT: LeftBehind = { ended: NOTHING, summaries: NOTHING, total: NOTHING };

/** The replayed history with its left-behind figures: empty rows, for a test that is not about the panel, unless given. */
export const served = (result: ReplayResult, leftBehind: LeftBehind = NOTHING_LEFT): ReplayResponse['replay'] => ({ ...result, leftBehind });

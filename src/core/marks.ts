// Pure: what a person sets on a session and how a change is applied to it (spec Behaviour 18 to 21, 28, Failure 40, 41), never the clock or the disk.
import { sessionName, type Named } from './wording';

/** One entry of the marks file; an entry with nothing set does not exist. `droppedAt` is a time in milliseconds. */
export interface Mark {
  name?: string;
  pinned?: boolean;
  droppedAt?: number;
}

/** Exactly one field is set; `name: null` removes the name. */
export type MarkChange = { name: string | null } | { pinned: boolean } | { dropped: boolean };

/** The body of PUT /api/marks: one change for every session named. */
export interface MarksRequest {
  ids: string[];
  change: MarkChange;
}

/** The marks of the sessions the request named and the history holds; an id whose entry the change removed maps to an empty mark. */
export interface MarksResponse {
  marks: Record<string, Mark>;
}

export const NAME_MAX = 80;

/** A name as it is kept: each line break or control character a space, then trimmed. */
export const cleanName = (raw: string): string => raw.replace(/[\p{Cc}\u2028\u2029]/gu, ' ').trim();

/** The mark after the change; a dropped session that is dropped again keeps its first time. */
export function applyChange(mark: Mark | undefined, change: MarkChange, now: number): Mark {
  const next: Mark = { ...mark };
  if ('name' in change) {
    if (change.name === null || change.name === '') delete next.name;
    else next.name = change.name;
  } else if ('pinned' in change) {
    if (change.pinned) next.pinned = true;
    else delete next.pinned;
  } else if (change.dropped) {
    next.droppedAt ??= now;
  } else {
    delete next.droppedAt;
  }
  return next;
}

/** The name every screen shows for a session: the person's own, else the one the log gives it. */
export const markedName = (s: Named & { marks?: Mark }): string => s.marks?.name ?? sessionName(s);

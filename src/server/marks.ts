// The marks file: the names, pins and drops a person sets, in the home folder (spec Behaviour 28, 29, Failure 41 to 45).
import { constants } from 'node:fs';
import { chmod, copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { applyChange, cleanName, NAME_MAX, type Mark, type MarkChange, type MarksRequest } from '../core/marks';
import { isRecord } from '../core/statusLine';
import { DIR_MODE, FILE_MODE, HOME_FILES } from './homeFolder';

export interface MarksStore {
  /** Settles once the file is read; the demo has none to read. */
  ready: Promise<void>;
  get: (id: string) => Mark | undefined;
  /**
   * Applies the change to every named id for which `isKnown` holds, after any change already under way, and writes the whole file.
   * Resolves with the new marks of those ids, or null when none is known, in which case nothing is written.
   */
  change: (request: MarksRequest, isKnown: (id: string) => boolean) => Promise<Record<string, Mark> | null>;
}

/** One entry as the file holds it, or null for an entry of the wrong shape. A name of nothing and a pin of false are no marks. */
function parseMark(value: unknown): Mark | null {
  if (!isRecord(value)) return null;
  const { name, pinned, droppedAt, ...unknown } = value;
  if (Object.keys(unknown).length > 0) return null;
  if (name !== undefined && typeof name !== 'string') return null;
  if (pinned !== undefined && typeof pinned !== 'boolean') return null;
  if (droppedAt !== undefined && !(typeof droppedAt === 'number' && Number.isFinite(droppedAt))) return null;
  const mark: Mark = {};
  if (name) mark.name = name;
  if (pinned) mark.pinned = true;
  if (droppedAt !== undefined) mark.droppedAt = droppedAt;
  return mark;
}

interface Loaded {
  marks: Map<string, Mark>;
  /** The file held something this version could not use, so it is kept before the first write replaces it. */
  isDamaged: boolean;
}

/** The file is foreign data: a file that cannot be read as a whole gives no marks, an entry of the wrong shape is left out and the rest kept. */
async function loadMarks(path: string): Promise<Loaded> {
  const none: Loaded = { marks: new Map(), isDamaged: false };
  let data: unknown;
  try {
    data = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return none;
    console.error(`cachewise: ${path} cannot be read, so it starts with no marks and keeps the file under another name before its first write:`, error);
    return { ...none, isDamaged: true };
  }
  if (!isRecord(data)) {
    console.error(`cachewise: ${path} is not an object of marks, so it starts with no marks and keeps the file under another name before its first write`);
    return { ...none, isDamaged: true };
  }
  const marks = new Map<string, Mark>();
  let skipped = 0;
  for (const [id, entry] of Object.entries(data)) {
    const mark = parseMark(entry);
    if (mark === null) skipped++;
    else if (Object.keys(mark).length > 0) marks.set(id, mark);
  }
  if (skipped > 0) console.error(`cachewise: ${skipped} entries of ${path} have the wrong shape and are left out; the file is kept under another name before the first write`);
  return { marks, isDamaged: skipped > 0 };
}

/** Copies the file to `<path>.bad`, or `.bad.2` and so on: a name taken is never overwritten, since the copy refuses to replace. */
async function keepAside(path: string): Promise<void> {
  for (let n = 1; ; n++) {
    const aside = n === 1 ? `${path}.bad` : `${path}.bad.${n}`;
    try {
      await copyFile(path, aside, constants.COPYFILE_EXCL);
      await chmod(aside, FILE_MODE);
      return;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code === 'ENOENT') return;
      if (code !== 'EEXIST') throw error;
    }
  }
}

/** The change, from a request body parsed at the edge; null when it names no session or does not set exactly one known field to a value of its type (Failure 40, 41). */
export function parseMarksRequest(body: unknown): MarksRequest | null {
  if (!isRecord(body) || !Array.isArray(body.ids) || body.ids.length === 0 || !body.ids.every((id) => typeof id === 'string') || !isRecord(body.change)) return null;
  const ids: string[] = body.ids;
  const keys = Object.keys(body.change);
  const { name, pinned, dropped } = body.change;
  let change: MarkChange | null = null;
  if (keys.length !== 1) return null;
  if (keys[0] === 'pinned' && typeof pinned === 'boolean') change = { pinned };
  else if (keys[0] === 'dropped' && typeof dropped === 'boolean') change = { dropped };
  else if (keys[0] === 'name' && name === null) change = { name: null };
  else if (keys[0] === 'name' && typeof name === 'string') {
    const clean = cleanName(name);
    if (clean.length <= NAME_MAX) change = { name: clean === '' ? null : clean };
  }
  return change && { ids, change };
}

/** In the demo the marks are kept in memory only: no file is read or written anywhere. */
export function createMarks(homeDir: string, isDemo = false): MarksStore {
  const path = join(homeDir, HOME_FILES.marks);
  let marks = new Map<string, Mark>();
  let isDamaged = false;
  let chain: Promise<unknown> = Promise.resolve();
  const ready = isDemo
    ? Promise.resolve()
    : loadMarks(path).then((loaded) => {
        marks = loaded.marks;
        isDamaged = loaded.isDamaged;
      });

  /** Written whole to a temporary name and renamed into place, so a crash leaves the old file or the new one, never half of either. */
  async function save(next: Map<string, Mark>): Promise<void> {
    await mkdir(homeDir, { recursive: true, mode: DIR_MODE });
    if (isDamaged) {
      await keepAside(path);
      isDamaged = false;
    }
    await writeFile(`${path}.tmp`, JSON.stringify(Object.fromEntries(next)), { mode: FILE_MODE });
    await rename(`${path}.tmp`, path);
  }

  return {
    ready,
    get: (id) => marks.get(id),
    change: ({ ids, change }, isKnown) => {
      const run = chain.then(async () => {
        await ready;
        const known = [...new Set(ids)].filter(isKnown);
        if (known.length === 0) return null;
        const next = new Map(marks);
        const now = Date.now();
        let isChanged = false;
        for (const id of known) {
          const before = JSON.stringify(marks.get(id) ?? {});
          const mark = applyChange(marks.get(id), change, now);
          if (JSON.stringify(mark) !== before) isChanged = true;
          if (Object.keys(mark).length === 0) next.delete(id);
          else next.set(id, mark);
        }
        if (isChanged) {
          if (!isDemo) await save(next);
          marks = next;
        }
        return Object.fromEntries(known.map((id) => [id, marks.get(id) ?? {}]));
      });
      chain = run.catch(() => undefined);
      return run;
    },
  };
}

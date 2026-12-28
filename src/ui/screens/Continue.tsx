import { useRef, useState } from 'react';
import { groupSessions, isDropped, isWarmAt, SORTS, type ContinueSession, type ContinueSort } from '../../core/continue';
import { markedName } from '../../core/marks';
import { useContinue } from '../api/history';
import { Column } from '../components/Column';
import { CostsNote } from '../components/CostsNote';
import { ContinueGroup, type DropLine, type GroupControl, type Landed } from '../components/ContinueGroup';
import { NoLogs } from '../components/NoLogs';
import { StaleShelf } from '../components/StaleShelf';
import { routeFragment } from '../lib/route';
import { useNow } from '../lib/useNow';

const CARD_LIMIT = 50;

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The sessions a person can pick up again, one card each, newest first unless sorted otherwise; the sort and the undo lines are not kept after leaving the screen (Behaviour 6, 20). */
export function Continue() {
  const { data, isPending, error } = useContinue();
  const [sort, setSort] = useState<ContinueSort>('recent');
  const [lines, setLines] = useState<DropLine[]>([]);
  const [landed, setLanded] = useState<Landed | null>(null);
  const shelfHeading = useRef<HTMLHeadingElement>(null);
  const bulkCount = useRef(0);
  const now = useNow();

  if (isPending) return <Column title="Continue"><section className="panel"><p role="status">Loading sessions...</p></section></Column>;
  if (error) return <Column title="Continue"><section className="panel"><p role="alert">Could not load sessions: {error.message}</p></section></Column>;
  if (!data.found) return <Column title="Continue"><section className="panel"><NoLogs logDir={data.logDir} /></section></Column>;

  const allSessions = <a href={routeFragment({ name: 'sessions' })}>All sessions</a>;
  if (data.sessions.length === 0) {
    return (
      <Column title="Continue">
        <section className="panel">
          <p className="empty" role="status">
            No session has made a request yet. A session appears here once Claude Code has run one. {allSessions} lists every session in the log folder.
          </p>
        </section>
      </Column>
    );
  }

  const held = new Set(lines.filter((l) => !l.isBulk).flatMap((l) => l.ids));
  const { list, shelf } = groupSessions(data.sessions, sort, now, held);
  const cards = (sessions: ContinueSession[]) => sessions.filter((s) => !held.has(s.id));
  const listCards = cards(list).length;
  const shelfCards = cards(shelf).length;
  const warm = cards(list).filter((s) => isWarmAt(s, now)).length;
  const hasShelf = shelf.length > 0 || lines.some((l) => l.isBulk) || (landed !== null && 'shelf' in landed);

  /** A line drawn by a press that has been saved: its Undo takes the focus. */
  const addLine = (line: DropLine) => {
    setLines((all) => [...all, line]);
    setLanded({ lineKey: line.key });
  };
  const control: GroupControl = {
    lines,
    landed,
    setLanded,
    onDropped: (s) => addLine({ key: s.id, ids: [s.id], text: `Dropped ${markedName(s)}.`, isBulk: false }),
    onUndone: (line) => {
      setLines((all) => all.filter((l) => l !== line));
      setLanded(line.isBulk ? { shelf: true } : { id: line.ids[0] as string, focus: { button: 'drop', pinned: null } });
    },
  };
  const onDroppedAll = (ids: string[]) => addLine({ key: `all-${bulkCount.current++}`, ids, text: `Dropped ${plural(ids.length, 'session')}.`, isBulk: true });

  return (
    <Column title="Continue">
      <CostsNote />
      <section className="panel">
        <p>
          Pick a past session up where you left it. Warm means the cache of its last request is still open, so waking it re-reads its context at the cheap cache read price. Cold means that window has
          ended, so waking it writes the whole context to the cache again, at the dearer cache write price. The wake cost is what that next request has to carry.
        </p>
        <p>
          {plural(listCards, 'session')} in the list, {warm} still warm.
        </p>
        {shelfCards > 0 && (
          <p>
            {plural(shelfCards, 'session')} on the Stale shelf, left out of the list.{' '}
            <button type="button" onClick={() => shelfHeading.current?.focus()}>
              Go to the Stale shelf
            </button>
          </p>
        )}
        <p>
          <label>
            Sort by{' '}
            <select
              value={sort}
              onChange={(e) => {
                const chosen = SORTS.find((s) => s.id === e.target.value);
                if (chosen) setSort(chosen.id);
              }}
            >
              {SORTS.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>{' '}
          {allSessions}
        </p>
      </section>
      {listCards === 0 && shelfCards > 0 && (
        <p className="empty" role="status">
          There is nothing recent to pick up.
        </p>
      )}
      {listCards === 0 && shelfCards === 0 && !data.sessions.some((s) => !isDropped(s)) && (
        <p className="empty" role="status">
          Every session is dropped. {allSessions} lists them, and each can be undone there.
        </p>
      )}
      <ContinueGroup sessions={list} isStale={false} cap={CARD_LIMIT} control={control} />
      {hasShelf && <StaleShelf sessions={shelf} control={control} headingRef={shelfHeading} onDroppedAll={onDroppedAll} />}
    </Column>
  );
}

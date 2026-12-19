import { useState } from 'react';
import { isWarmAt, SORTS, sortSessions, type ContinueSort } from '../../core/continue';
import { useContinue } from '../api/history';
import { Capped } from '../components/Capped';
import { Column } from '../components/Column';
import { ContinueCard } from '../components/ContinueCard';
import { NoLogs } from '../components/NoLogs';
import { routeFragment } from '../lib/route';
import { useNow } from '../lib/useNow';

const CARD_LIMIT = 50;

/** The sessions a person can pick up again, one card each, newest first unless sorted otherwise; the sort is not kept after leaving the screen (Behaviour 6). */
export function Continue() {
  const { data, isPending, error } = useContinue();
  const [sort, setSort] = useState<ContinueSort>('recent');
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

  const sessions = sortSessions(data.sessions, sort, now);
  const warm = sessions.filter((s) => isWarmAt(s, now)).length;

  return (
    <Column title="Continue">
      <section className="panel">
        <p>
          Pick a past session up where you left it. Warm means the cache of its last request is still open, so waking it re-reads its context at the cheap cache read price. Cold means that window has
          ended, so waking it writes the whole context to the cache again, at the dearer cache write price. The wake cost is what that next request has to carry.
        </p>
        <p>
          {sessions.length} {sessions.length === 1 ? 'session' : 'sessions'} in the list, {warm} still warm.
        </p>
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
      <Capped items={sessions} cap={CARD_LIMIT}>
        {(shown) => (
          <div className="cards">
            {shown.map((s) => (
              <ContinueCard key={s.id} session={s} />
            ))}
          </div>
        )}
      </Capped>
    </Column>
  );
}

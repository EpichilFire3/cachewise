import { useEffect, useRef, useState } from 'react';
import { chipOf, CHIPS, CLIENTS, firstClient, sortSessions, SORTS, type Chip, type ContinueSession, type ContinueSort } from '../../core/continue';
import { isColdAt } from '../../core/live';
import { useContinue } from '../api/history';
import { useLive } from '../api/live';
import { CostsNote } from '../components/CostsNote';
import { ContinueGroup, type Landed } from '../components/ContinueGroup';
import { NoLogs } from '../components/NoLogs';
import { useClient } from '../lib/client';
import { routeFragment } from '../lib/route';
import { useNow } from '../lib/useNow';

const CARD_LIMIT = 50;

/** The sessions a person can pick up again, one card each, filtered by the chips; the chips, the sort and the undo lines are not kept after leaving the screen. */
export function Continue() {
  const { data, isPending, error } = useContinue();
  const live = useLive();
  const [sort, setSort] = useState<ContinueSort>('recent');
  const [chipsOn, setChipsOn] = useState<ReadonlySet<Chip>>(new Set<Chip>(['warm', 'cold']));
  const [archived, setArchived] = useState<ReadonlySet<string>>(new Set());
  const [landed, setLanded] = useState<Landed | null>(null);
  const [client, setClient] = useClient(firstClient(data?.sessions ?? []));
  const landedButton = useRef<HTMLButtonElement>(null);
  const now = useNow();

  const landedChip = landed !== null && 'chip' in landed ? landed.chip : null;
  // The focus is the DOM's, which only an effect can reach once the card it was on has left.
  useEffect(() => {
    if (landedChip === null) return;
    landedButton.current?.focus();
    setLanded(null);
  }, [landedChip]);

  if (isPending) return <section className="panel"><p role="status">Loading sessions...</p></section>;
  if (error) return <section className="panel"><p role="alert">Could not load sessions: {error.message}</p></section>;
  if (!data.found) return <section className="panel"><NoLogs logDir={data.logDir} /></section>;

  if (data.sessions.length === 0) {
    return (
      <section className="panel">
        <p className="empty" role="status">
          No session has made a request yet. A session appears here once Claude Code has run one. <a href={routeFragment({ name: 'sessions' })}>All sessions</a> lists every session in the log folder.
        </p>
      </section>
    );
  }

  const working = new Set(live.data?.cards.filter((c) => c.state === 'working' && !isColdAt(c, now)).map((c) => c.sessionId));
  const chipFor = (s: ContinueSession): Chip => chipOf(s, now, working.has(s.id));
  const sorted = sortSessions(data.sessions, sort, now);
  const listed = sorted.filter((s) => chipsOn.has(chipFor(s)));
  const hasEntries = listed.length > 0 || sorted.some((s) => archived.has(s.id));

  const toggle = (chip: Chip) => {
    const next = new Set(chipsOn);
    if (!next.delete(chip)) next.add(chip);
    setChipsOn(next);
  };

  return (
    <>
      <CostsNote />
      <p>Resume a past session. Warm ones are cheap; cold ones re-read everything.</p>
      <div className="toolbar">
        <fieldset className="segmented">
          <legend>Where do you use Claude?</legend>
          {CLIENTS.map(({ id, label }) => (
            <label key={id}>
              {/* Not onChange: pressing the radio that is already checked is a choice too. It fires no change, and Space on it fires no click in Chromium. */}
              <input type="radio" name="client" value={id} checked={client === id} readOnly onClick={() => setClient(id)} onKeyUp={(e) => e.key === ' ' && setClient(id)} />
              <span className="segment">{label}</span>
            </label>
          ))}
        </fieldset>
        <div className="chips" role="group" aria-label="Show sessions">
          {CHIPS.map(({ id, label }) => (
            <button key={id} type="button" ref={id === landedChip ? landedButton : undefined} aria-pressed={chipsOn.has(id)} onClick={() => toggle(id)}>
              {label} {sorted.filter((s) => chipFor(s) === id).length}
            </button>
          ))}
        </div>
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
        </label>
      </div>
      {!hasEntries && (
        <p className="empty" role="status">
          No session is under the filters that are on. Turn another one on to see more.
        </p>
      )}
      <ContinueGroup
        sessions={sorted}
        cap={CARD_LIMIT}
        client={client}
        chipsOn={chipsOn}
        chipFor={chipFor}
        working={working}
        archived={archived}
        landed={landed}
        setLanded={setLanded}
        setArchived={setArchived}
      />
    </>
  );
}

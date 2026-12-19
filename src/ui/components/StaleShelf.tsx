import { useEffect, useRef, type Ref } from 'react';
import type { ContinueSession } from '../../core/continue';
import { ContinueGroup, UndoLine, type GroupControl } from './ContinueGroup';
import { MarkButton } from './MarkButton';

const SHELF_LIMIT = 5;

interface StaleShelfProps {
  /** In order, with the sessions dropped a moment ago, whose undo lines stand in their places. */
  sessions: ContinueSession[];
  control: GroupControl;
  /** The heading, which the first panel's button moves the view and the focus to. */
  headingRef: Ref<HTMLHeadingElement>;
  /** One press of Drop all dropped these sessions. */
  onDroppedAll: (ids: string[]) => void;
}

/** The sessions idle for two days or more that are not pinned, asking "Keep or drop?" on each card, with Drop all for every one of them (Behaviour 23 to 25). */
export function StaleShelf({ sessions, control, headingRef, onDroppedAll }: StaleShelfProps) {
  const { lines, landed, setLanded, onUndone } = control;
  const dropAll = useRef<HTMLButtonElement>(null);
  const cards = sessions.filter((s) => !lines.some((l) => !l.isBulk && l.ids[0] === s.id));
  const shelfAtLeast = landed && 'shelfAtLeast' in landed ? landed.shelfAtLeast : null;

  // After an Undo of Drop all, the focus waits for the shelf to hold the sessions it gave back.
  useEffect(() => {
    if (shelfAtLeast === null || cards.length < shelfAtLeast) return;
    dropAll.current?.focus();
    setLanded(null);
  }, [shelfAtLeast, cards.length, setLanded]);

  return (
    <section className="shelf">
      <div className="continue-head">
        <h2 ref={headingRef} tabIndex={-1}>
          Stale
        </h2>
        {cards.length > 0 && (
          <MarkButton ref={dropAll} ids={cards.map((s) => s.id)} change={{ dropped: true }} onSaved={() => onDroppedAll(cards.map((s) => s.id))}>
            Drop all {cards.length}
          </MarkButton>
        )}
      </div>
      {lines
        .filter((l) => l.isBulk)
        .map((line) => (
          <UndoLine key={line.key} line={line} onUndone={onUndone} />
        ))}
      <ContinueGroup sessions={sessions} isStale cap={SHELF_LIMIT} control={control} />
    </section>
  );
}

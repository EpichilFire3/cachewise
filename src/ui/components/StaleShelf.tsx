import { useEffect, useRef, type RefObject } from 'react';
import type { ContinueSession } from '../../core/continue';
import { ContinueGroup, UndoLine, type DropLine, type GroupControl } from './ContinueGroup';
import { MarkButton } from './MarkButton';

const SHELF_LIMIT = 5;

interface StaleShelfProps {
  /** In order, with the sessions dropped a moment ago, whose undo lines stand at the top of the shelf with the Drop all line. */
  sessions: ContinueSession[];
  control: GroupControl;
  /** The heading, which the first panel's button moves the view and the focus to. */
  headingRef: RefObject<HTMLHeadingElement | null>;
  /** One press of Drop all dropped these sessions. */
  onDroppedAll: (ids: string[]) => void;
}

/** The sessions idle for two days or more that are not pinned, asking "Keep or drop?" on each card, with Drop all for every one of them (Behaviour 23 to 25). */
export function StaleShelf({ sessions, control, headingRef, onDroppedAll }: StaleShelfProps) {
  const { lines, landed, setLanded } = control;
  const dropAll = useRef<HTMLButtonElement>(null);
  const isSingleLine = (l: DropLine) => !l.isBulk && sessions.some((s) => s.id === l.ids[0]);
  const cards = sessions.filter((s) => !lines.some((l) => !l.isBulk && l.ids[0] === s.id));
  const isLanded = landed !== null && 'shelf' in landed;

  // After an Undo of Drop all the screen holds whatever came back: the focus goes to Drop all, or to the heading when no card did.
  useEffect(() => {
    if (!isLanded) return;
    (dropAll.current ?? headingRef.current)?.focus();
    setLanded(null);
  }, [isLanded, headingRef, setLanded]);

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
        .filter((l) => l.isBulk || isSingleLine(l))
        .map((line) => (
          <UndoLine key={line.key} line={line} control={control} />
        ))}
      <ContinueGroup sessions={cards} isStale cap={SHELF_LIMIT} control={control} />
    </section>
  );
}

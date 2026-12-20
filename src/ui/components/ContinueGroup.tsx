import { useEffect, useRef, type ReactNode } from 'react';
import { isPinned, type ContinueSession } from '../../core/continue';
import { Capped } from './Capped';
import { ContinueCard, type CardFocus } from './ContinueCard';
import { MarkButton } from './MarkButton';

/** What an undo line stands for: one dropped session in the place of its card, or the sessions one Drop all dropped. */
export interface DropLine {
  key: string;
  ids: string[];
  text: string;
  isBulk: boolean;
}

/** Where the keyboard focus goes once the screen has the fetched marks: a card's button, the Undo of a line just drawn, or the shelf's Drop all (its heading when no card is on the shelf). */
export type Landed = { id: string; focus: CardFocus } | { lineKey: string } | { shelf: true };

export interface GroupControl {
  lines: DropLine[];
  landed: Landed | null;
  setLanded: (landed: Landed | null) => void;
  onDropped: (session: ContinueSession) => void;
  onUndone: (line: DropLine) => void;
}

export function UndoLine({ line, control }: { line: DropLine; control: GroupControl }) {
  const { landed, setLanded, onUndone } = control;
  const undo = useRef<HTMLButtonElement>(null);
  const isLanded = landed !== null && 'lineKey' in landed && landed.lineKey === line.key;

  // Only a line drawn by the press just made takes the focus, never one that comes back to the screen later.
  useEffect(() => {
    if (!isLanded) return;
    undo.current?.focus();
    setLanded(null);
  }, [isLanded, setLanded]);

  return (
    <p className="empty">
      {line.text}{' '}
      <MarkButton ref={undo} ids={line.ids} change={{ dropped: false }} onSaved={() => onUndone(line)}>
        Undo
      </MarkButton>
    </p>
  );
}

interface ContinueGroupProps {
  /** In order, a session dropped a moment ago included: its undo line takes its place and counts toward the cap of no one. */
  sessions: ContinueSession[];
  isStale: boolean;
  cap: number;
  control: GroupControl;
}

/** The cards of the list or of the shelf: the first `cap` cards then "Show all N", with the undo lines of dropped sessions in the places of their cards (Behaviour 7, 20, 23). */
export function ContinueGroup({ sessions, isStale, cap, control }: ContinueGroupProps) {
  const { lines, landed, setLanded, onDropped } = control;
  const lineOf = (id: string): DropLine | undefined => lines.find((l) => !l.isBulk && l.ids[0] === id);
  const landedId = landed && 'id' in landed ? landed.id : null;
  const cards = sessions.filter((s) => !lineOf(s.id));
  // A card that lands past the cut opens the group in full, so it is never out of sight.
  const isLandedPastCut = cards.slice(cap).some((s) => s.id === landedId);

  return (
    <Capped items={cards} cap={cap} isForcedOpen={isLandedPastCut}>
      {(shown) => {
        const visible = new Set(shown);
        const entries: ReactNode[] = [];
        for (const s of sessions) {
          const line = lineOf(s.id);
          // A line is kept whatever the cut and the sort (Behaviour 20); only the cards past the cut are hidden.
          if (!line && !visible.has(s)) continue;
          entries.push(
            line ? (
              <UndoLine key={s.id} line={line} control={control} />
            ) : (
              <ContinueCard
                key={s.id}
                session={s}
                isStale={isStale}
                focus={landed && 'id' in landed && landed.id === s.id ? landed.focus : null}
                onFocused={() => setLanded(null)}
                onMoved={() => setLanded({ id: s.id, focus: { button: 'pin', pinned: !isPinned(s) } })}
                onDropped={() => onDropped(s)}
              />
            ),
          );
        }
        return entries.length > 0 && <div className="cards">{entries}</div>;
      }}
    </Capped>
  );
}

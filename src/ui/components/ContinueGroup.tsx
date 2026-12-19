import type { ReactNode } from 'react';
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

/** Where the keyboard focus goes once the screen has the fetched marks: a card's button, or the shelf's Drop all once the shelf holds that many cards. */
export type Landed = { id: string; focus: CardFocus } | { shelfAtLeast: number };

export interface GroupControl {
  lines: DropLine[];
  landed: Landed | null;
  setLanded: (landed: Landed | null) => void;
  onDropped: (session: ContinueSession) => void;
  onUndone: (line: DropLine) => void;
}

export function UndoLine({ line, onUndone }: { line: DropLine; onUndone: (line: DropLine) => void }) {
  return (
    <p className="empty">
      {line.text}{' '}
      <MarkButton autoFocus ids={line.ids} change={{ dropped: false }} onSaved={() => onUndone(line)}>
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
  const { lines, landed, setLanded, onDropped, onUndone } = control;
  const lineOf = (id: string): DropLine | undefined => lines.find((l) => !l.isBulk && l.ids[0] === id);
  const landedId = landed && 'id' in landed ? landed.id : null;

  return (
    <Capped items={sessions.filter((s) => !lineOf(s.id))} cap={cap} reveal={(s) => s.id === landedId}>
      {(shown) => {
        const visible = new Set(shown);
        const entries: ReactNode[] = [];
        for (const s of sessions) {
          const line = lineOf(s.id);
          // The cards past the cut are hidden, and the lines after them with them: a line is shown only where every card before it is.
          if (!line && !visible.has(s)) break;
          entries.push(
            line ? (
              <UndoLine key={s.id} line={line} onUndone={onUndone} />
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

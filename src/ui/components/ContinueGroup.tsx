import { useEffect, useRef, type ReactNode } from 'react';
import { CHIPS, isDropped, isPinned, type Chip, type Client, type ContinueSession } from '../../core/continue';
import { Capped } from './Capped';
import { ContinueCard, type CardFocus } from './ContinueCard';
import { MarkButton } from './MarkButton';

/** Where the keyboard focus goes once the screen has the fetched marks: a card, the Undo of a line just drawn, or a filter chip. */
export type Landed = { id: string; focus: CardFocus } | { lineKey: string } | { chip: Chip };

interface UndoLineProps {
  id: string;
  isLanded: boolean;
  onFocused: () => void;
  onUndone: () => void;
}

function UndoLine({ id, isLanded, onFocused, onUndone }: UndoLineProps) {
  const undo = useRef<HTMLButtonElement>(null);

  // Only a line drawn by the press just made takes the focus, never one that comes back to the screen later.
  useEffect(() => {
    if (!isLanded) return;
    undo.current?.focus();
    onFocused();
  }, [isLanded, onFocused]);

  return (
    <p className="empty">
      Archived.{' '}
      <MarkButton ref={undo} ids={[id]} change={{ dropped: false }} onSaved={onUndone}>
        Undo
      </MarkButton>
    </p>
  );
}

interface ContinueGroupProps {
  /** Every session, in the order chosen; the ones under no chip that is on are left out. */
  sessions: ContinueSession[];
  cap: number;
  client: Client;
  chipsOn: ReadonlySet<Chip>;
  chipFor: (session: ContinueSession) => Chip;
  /** The ids of the sessions Claude is working in. */
  working: ReadonlySet<string>;
  /** The sessions archived on this visit, each with an undo line where its card was. */
  archived: ReadonlySet<string>;
  landed: Landed | null;
  setLanded: (landed: Landed | null) => void;
  setArchived: (ids: ReadonlySet<string>) => void;
}

/** The cards of the list: the first `cap` cards then "Show all N", with the undo lines of archived sessions in the places of their cards. */
export function ContinueGroup({ sessions, cap, client, chipsOn, chipFor, working, archived, landed, setLanded, setArchived }: ContinueGroupProps) {
  // A neighbour's name waits for the fetched marks to slide it into the cut, so it opens nothing.
  const landedId = landed && 'id' in landed && landed.focus.on !== 'name' ? landed.id : null;
  const cards = sessions.filter((s) => chipsOn.has(chipFor(s)));
  // A card that lands past the cut opens the group in full, so it is never out of sight.
  const isLandedPastCut = cards.slice(cap).some((s) => s.id === landedId);

  /** Restored, by Undo or Restore: the focus follows the card when a chip that is on still shows it. */
  const restore = (s: ContinueSession) => {
    setArchived(new Set([...archived].filter((id) => id !== s.id)));
    const { droppedAt: _, ...marks } = s.marks ?? {};
    setLanded(chipsOn.has(chipFor({ ...s, marks })) ? { id: s.id, focus: { on: 'archive', pinned: null } } : { chip: 'archived' });
  };

  /** `s` is leaving the list: the focus goes to the name of the card after it, else the one before it, else the first chip. */
  const leave = (s: ContinueSession) => {
    const at = cards.indexOf(s);
    const next = cards[at + 1] ?? cards[at - 1];
    setLanded(next ? { id: next.id, focus: { on: 'name', pinned: null } } : { chip: CHIPS[0].id });
  };

  const move = (s: ContinueSession) => {
    const pinned = !isPinned(s);
    if (chipsOn.has(chipFor({ ...s, marks: { ...s.marks, pinned } }))) setLanded({ id: s.id, focus: { on: 'pin', pinned } });
    else leave(s);
  };

  return (
    <Capped items={cards} cap={cap} isForcedOpen={isLandedPastCut}>
      {(shown) => {
        const visible = new Set(shown);
        const entries: ReactNode[] = [];
        for (const s of sessions) {
          // A line is kept whatever the cut, the sort and the chips.
          if (archived.has(s.id) && isDropped(s)) {
            entries.push(
              <UndoLine
                key={`line-${s.id}`}
                id={s.id}
                isLanded={landed !== null && 'lineKey' in landed && landed.lineKey === s.id}
                onFocused={() => setLanded(null)}
                onUndone={() => restore(s)}
              />,
            );
          }
          if (!visible.has(s)) continue;
          entries.push(
            <ContinueCard
              key={s.id}
              session={s}
              client={client}
              isWorking={working.has(s.id)}
              focus={landed && 'id' in landed && landed.id === s.id ? landed.focus : null}
              onFocused={() => setLanded(null)}
              onMoved={() => move(s)}
              onArchived={() => {
                setArchived(new Set([...archived, s.id]));
                // With the Archived chip on the card stays, and Undo takes the focus its button had.
                if (chipsOn.has('archived')) setLanded({ lineKey: s.id });
                else leave(s);
              }}
              onRestored={() => restore(s)}
            />,
          );
        }
        return entries.length > 0 && <div className="cards">{entries}</div>;
      }}
    </Capped>
  );
}

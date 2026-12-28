import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ageOf, contextOf, copyTextOf, isPinned, isWarmAt, SAFE_SESSION_ID, wakeParts, type ContinueSession } from '../../core/continue';
import { markedName } from '../../core/marks';
import { useDisplayMode } from '../lib/displayMode';
import { useCopy } from '../lib/useCopy';
import { useNow } from '../lib/useNow';
import { formatCountdown } from '../lib/format';
import { routeFragment } from '../lib/route';
import { CopyByHand } from './CopyByHand';
import { CopyLabel } from './CopyLabel';
import { Count, Dollars, Statement } from './Figure';
import { MarkButton } from './MarkButton';
import { NameField } from './NameField';
import { OverflowMenu } from './OverflowMenu';
import { StateChip } from './StateChip';

/** Copies the resume command, or for an id a terminal could act on the id alone; a browser that refuses the clipboard gets the text in a box to copy by hand (Failure 37, 38). */
function CopyResume({ session, children }: { session: ContinueSession; children?: ReactNode }) {
  const [copy, press] = useCopy();
  const button = useRef<HTMLButtonElement>(null);
  const isSafe = SAFE_SESSION_ID.test(session.id);

  const copied = isSafe ? `Copied. Paste it in a terminal${session.projectPath === null ? '' : ` in ${session.projectPath}`}.` : 'Copied the session id.';
  return (
    <>
      <div className="card-actions">
        <button type="button" ref={button} className="primary with-icon" onClick={() => press(copyTextOf(session.id))}>
          <CopyLabel idle={isSafe ? 'Copy resume command' : 'Copy session id'} isCopied={copy.kind === 'copied' && copy.isFresh} />
        </button>
        {children}
      </div>
      {/* Stays after the button has gone back: the folder to paste in is still wanted. Its room is held from the start. */}
      <small className="hold" role="status" data-hold={copied}>
        {copy.kind === 'copied' && <span>{copied}</span>}
      </small>
      {!isSafe && <small>There is no resume command: this id holds characters a terminal could act on.</small>}
      {copy.kind === 'refused' && <CopyByHand key={copy.attempt} text={copy.text} rows={2} anchor={button} />}
    </>
  );
}

/**
 * The button the keyboard focus goes to once a card has moved or come back. `pinned` is the pin the card must show before it takes the focus: until the fetched marks
 * say so, the card is still where it was and a move is yet to come; null when the card is new on the screen.
 */
export interface CardFocus {
  button: 'pin' | 'drop';
  pinned: boolean | null;
}

interface ContinueCardProps {
  session: ContinueSession;
  /** On the Stale shelf: the card asks "Keep or drop?" and Keep stands in place of Pin. */
  isStale: boolean;
  focus: CardFocus | null;
  /** The card took the focus it was sent. */
  onFocused: () => void;
  /** Pin, Unpin or Keep was saved: the card lands where it now belongs and keeps the keyboard focus. */
  onMoved: () => void;
  onDropped: () => void;
}

/** One session to pick up again; warm or cold follows the clock of the tab, so a card turns cold when its window ends with no reload (Behaviour 12). */
export function ContinueCard({ session, isStale, focus, onFocused, onMoved, onDropped }: ContinueCardProps) {
  const now = useNow();
  // Accessible shows every action all the time, and the shelf asks "Keep or drop?", so neither hides them in the menu.
  const isAccessible = useDisplayMode() === 'accessible';
  const [isNaming, setNaming] = useState(false);
  // The button a moved or renamed card hands the focus back to: the menu's, or on the shelf the one pressed.
  const menuButton = useRef<HTMLButtonElement>(null);
  const pinButton = useRef<HTMLButtonElement>(null);
  const dropButton = useRef<HTMLButtonElement>(null);
  const nameButton = useRef<HTMLButtonElement>(null);
  const isNameClosed = useRef(false);
  const isWarm = isWarmAt(session, now);
  const isInline = isStale || isAccessible;

  const target = focus && (focus.pinned === null || focus.pinned === isPinned(session)) ? focus.button : null;
  useEffect(() => {
    if (target === null) return;
    (menuButton.current ?? (target === 'pin' ? pinButton : dropButton).current)?.focus();
    onFocused();
  }, [target, onFocused]);

  // The field takes the focus when it opens; Name takes it back when it closes, saved or not.
  useEffect(() => {
    if (isNaming || !isNameClosed.current) return;
    isNameClosed.current = false;
    (menuButton.current ?? nameButton.current)?.focus();
  }, [isNaming]);

  /** Name, Pin and Drop; `done` closes the menu they are in once a press has taken effect. */
  const actions = (done: () => void) => (
    <>
      {!isNaming && (
        <button
          type="button"
          ref={nameButton}
          onClick={() => {
            done();
            setNaming(true);
          }}
        >
          Name
        </button>
      )}{' '}
      <MarkButton
        ref={pinButton}
        ids={[session.id]}
        change={{ pinned: !isPinned(session) }}
        onSaved={() => {
          done();
          onMoved();
        }}
      >
        {isStale ? 'Keep' : isPinned(session) ? 'Unpin' : 'Pin'}
      </MarkButton>{' '}
      <MarkButton
        ref={dropButton}
        ids={[session.id]}
        change={{ dropped: true }}
        onSaved={() => {
          done();
          onDropped();
        }}
      >
        Drop
      </MarkButton>
    </>
  );

  return (
    <article className="card continue-card">
      <div className="continue-head">
        <h3>
          <a href={routeFragment({ name: 'session', id: session.id })}>{markedName(session)}</a>
        </h3>
        <StateChip state={isWarm ? 'waiting' : 'cold'} />
        {isWarm && <small>{formatCountdown(session.expiresAt - now)} left</small>}
      </div>
      <p>
        <small>
          {session.project}, left {ageOf(now - session.lastTs)}, {session.model}
        </small>
      </p>
      <p className="context">
        <Count n={contextOf(session)} /> <small>of context</small>
      </p>
      <p>
        {wakeParts(session, now).map((part, i) =>
          typeof part === 'string' ? part : 'tokens' in part ? <Statement key={i} {...part} /> : part.cost ? <Dollars key={i} cost={part.cost} /> : <span key={i}>no price</span>,
        )}
      </p>
      {isStale && <p>Keep or drop?</p>}
      <CopyResume session={session}>
        {!isInline && (
          <OverflowMenu ref={menuButton} label={`More actions for ${markedName(session)}`}>
            {actions}
          </OverflowMenu>
        )}
      </CopyResume>
      {isNaming && (
        <p>
          <NameField
            session={session}
            onClose={() => {
              isNameClosed.current = true;
              setNaming(false);
            }}
          />
        </p>
      )}
      {isInline && <p>{actions(() => undefined)}</p>}
    </article>
  );
}

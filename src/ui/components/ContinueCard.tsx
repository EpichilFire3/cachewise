import { useEffect, useRef, useState } from 'react';
import { ageOf, contextOf, isDropped, isPinned, isWarmAt, type Client, type ContinueSession } from '../../core/continue';
import { markedName } from '../../core/marks';
import { sessionName } from '../../core/wording';
import { useDisplayMode } from '../lib/displayMode';
import { useNow } from '../lib/useNow';
import { formatCountdown } from '../lib/format';
import { routeFragment } from '../lib/route';
import { Dollars, Statement } from './Figure';
import { Icon } from './Icon';
import { MarkButton } from './MarkButton';
import { NameField } from './NameField';
import { OverflowMenu } from './OverflowMenu';
import { Reopen } from './Reopen';
import { StateChip } from './StateChip';

/**
 * Where on a card the keyboard focus goes once a card has moved or come back (a button), or once its neighbour has left the list (its name). `pinned` is the pin the card must show before it takes the focus: until the fetched marks
 * say so, the card is still where it was and a move is yet to come; null when the card is new on the screen.
 */
export interface CardFocus {
  on: 'pin' | 'archive' | 'name';
  pinned: boolean | null;
}

interface ContinueCardProps {
  session: ContinueSession;
  client: Client;
  isWorking: boolean;
  focus: CardFocus | null;
  /** The card took the focus it was sent. */
  onFocused: () => void;
  /** Pin or Unpin was saved: the card lands where it now belongs and keeps the keyboard focus. */
  onMoved: () => void;
  onArchived: () => void;
  onRestored: () => void;
}

/** What waking the session costs, tokens first; warm, the cost once cold follows. */
function Stake({ session, now }: { session: ContinueSession; now: number }) {
  const { wake } = session;
  const isWarm = isWarmAt(session, now);
  return (
    <>
      <p className="context">
        {isWarm ? 'Reuses ' : 'Re-reads '}
        <Statement tokens={contextOf(session)} cost={(isWarm ? wake?.now : wake?.cold) ?? null} />
      </p>
      {isWarm && wake && (
        <p>
          <Dollars cost={wake.cold} /> after {formatCountdown(session.expiresAt - now)}.
        </p>
      )}
    </>
  );
}

/** One session to pick up again; warm or cold follows the clock of the tab, so a card turns cold when its window ends with no reload. */
export function ContinueCard({ session, client, isWorking, focus, onFocused, onMoved, onArchived, onRestored }: ContinueCardProps) {
  const now = useNow();
  // Accessible shows every action all the time, so it hides none in the menu.
  const isAccessible = useDisplayMode() === 'accessible';
  const [isNaming, setNaming] = useState(false);
  // The button a moved or renamed card hands the focus back to: the menu's, or in Accessible the one pressed.
  const menuButton = useRef<HTMLButtonElement>(null);
  const pinButton = useRef<HTMLButtonElement>(null);
  const archiveButton = useRef<HTMLButtonElement>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const nameLink = useRef<HTMLAnchorElement>(null);
  const isNameClosed = useRef(false);
  const isWarm = isWarmAt(session, now);
  const isArchived = isDropped(session);

  const target = focus && (focus.pinned === null || focus.pinned === isPinned(session)) ? focus.on : null;
  useEffect(() => {
    if (target === null) return;
    const button = menuButton.current ?? (target === 'pin' ? pinButton : archiveButton).current;
    (target === 'name' ? nameLink.current : button)?.focus();
    onFocused();
  }, [target, onFocused]);

  // The field takes the focus when it opens; Rename takes it back when it closes, saved or not.
  useEffect(() => {
    if (isNaming || !isNameClosed.current) return;
    isNameClosed.current = false;
    (menuButton.current ?? renameButton.current)?.focus();
  }, [isNaming]);

  /** Rename, Pin and Archive; `done` closes the menu they are in once a press has taken effect. */
  const actions = (done: () => void) => (
    <>
      <button
        type="button"
        ref={renameButton}
        onClick={() => {
          done();
          setNaming(true);
        }}
      >
        Rename
      </button>{' '}
      <MarkButton
        ref={pinButton}
        ids={[session.id]}
        change={{ pinned: !isPinned(session) }}
        onSaved={() => {
          done();
          onMoved();
        }}
      >
        {isPinned(session) ? 'Unpin' : 'Pin'}
      </MarkButton>{' '}
      {!isArchived && (
        <MarkButton
          ref={archiveButton}
          ids={[session.id]}
          change={{ dropped: true }}
          onSaved={() => {
            done();
            onArchived();
          }}
        >
          Archive
        </MarkButton>
      )}
    </>
  );

  return (
    <article className="card continue-card">
      <div className="continue-head">
        <h3>
          <a ref={nameLink} href={routeFragment({ name: 'session', id: session.id })}>
            {markedName(session)}
          </a>
        </h3>
        <StateChip state={isWorking ? 'working' : isWarm ? 'waiting' : 'cold'} />
        {!isWorking && isWarm && <small>{formatCountdown(session.expiresAt - now)}</small>}
        {!isAccessible && !isNaming && (
          <OverflowMenu ref={menuButton} label={`More actions for ${markedName(session)}`}>
            {actions}
          </OverflowMenu>
        )}
      </div>
      {isWorking ? <p className="context">Claude is working.</p> : <Stake session={session} now={now} />}
      <p>
        <small>
          <Icon name="folder" /> {session.project} / {session.model} / last active {ageOf(now - session.lastTs)}
        </small>
      </p>
      {isNaming ? (
        <p>
          <NameField
            session={session}
            onClose={() => {
              isNameClosed.current = true;
              setNaming(false);
            }}
          />
        </p>
      ) : (
        <>
          {!isWorking && <Reopen id={session.id} name={sessionName(session)} ownName={session.marks?.name} projectPath={session.projectPath} client={client} />}
          {(isArchived || isAccessible) && (
            <div className="card-actions">
              {isArchived && (
                <MarkButton ids={[session.id]} change={{ dropped: false }} onSaved={onRestored}>
                  Restore
                </MarkButton>
              )}
              {isAccessible && actions(() => undefined)}
            </div>
          )}
        </>
      )}
    </article>
  );
}

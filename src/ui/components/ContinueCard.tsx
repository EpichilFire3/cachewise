import { useEffect, useRef, useState } from 'react';
import { ageOf, contextOf, copyTextOf, isPinned, isWarmAt, SAFE_SESSION_ID, wakeParts, type ContinueSession } from '../../core/continue';
import { markedName } from '../../core/marks';
import { useCopy } from '../lib/useCopy';
import { useNow } from '../lib/useNow';
import { formatCountdown } from '../lib/format';
import { routeFragment } from '../lib/route';
import { CopyByHand } from './CopyByHand';
import { Count, Dollars, Statement } from './Figure';
import { MarkButton } from './MarkButton';
import { NameField } from './NameField';

/** Copies the resume command, or for an id a terminal could act on the id alone; a browser that refuses the clipboard gets the text in a box to copy by hand (Failure 37, 38). */
function CopyResume({ session }: { session: ContinueSession }) {
  const [copy, press] = useCopy();
  const isSafe = SAFE_SESSION_ID.test(session.id);

  const copied = isSafe ? `Copied. Paste it in a terminal${session.projectPath === null ? '' : ` in ${session.projectPath}`}.` : 'Copied the session id.';
  return (
    <>
      <p>
        <button type="button" className="primary" onClick={() => press(copyTextOf(session.id))}>
          {isSafe ? 'Copy resume command' : 'Copy session id'}
        </button>
        {copy.kind === 'copied' && <span role="status"> {copied}</span>}
      </p>
      {!isSafe && <small>There is no resume command: this id holds characters a terminal could act on.</small>}
      {copy.kind === 'refused' && <CopyByHand text={copy.text} rows={2} />}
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
  const [isNaming, setNaming] = useState(false);
  const pinButton = useRef<HTMLButtonElement>(null);
  const dropButton = useRef<HTMLButtonElement>(null);
  const nameButton = useRef<HTMLButtonElement>(null);
  const isNameClosed = useRef(false);
  const isWarm = isWarmAt(session, now);
  const target = focus && (focus.pinned === null || focus.pinned === isPinned(session)) ? focus.button : null;
  useEffect(() => {
    if (target === null) return;
    (target === 'pin' ? pinButton : dropButton).current?.focus();
    onFocused();
  }, [target, onFocused]);

  // The field takes the focus when it opens; Name takes it back when it closes, saved or not.
  useEffect(() => {
    if (isNaming || !isNameClosed.current) return;
    isNameClosed.current = false;
    nameButton.current?.focus();
  }, [isNaming]);

  return (
    <article className="card continue-card">
      <div className="continue-head">
        <h3>
          <a href={routeFragment({ name: 'session', id: session.id })}>{markedName(session)}</a>
        </h3>
        {isWarm ? (
          <a className="badge state-waiting" href={routeFragment({ name: 'live' })}>
            warm, {formatCountdown(session.expiresAt - now)} left
          </a>
        ) : (
          <span className="badge state-cold">cold</span>
        )}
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
      <CopyResume session={session} />
      <p>
        {isNaming ? (
          <NameField
            session={session}
            onClose={() => {
              isNameClosed.current = true;
              setNaming(false);
            }}
          />
        ) : (
          <button type="button" ref={nameButton} onClick={() => setNaming(true)}>
            Name
          </button>
        )}{' '}
        <MarkButton ref={pinButton} ids={[session.id]} change={{ pinned: !isPinned(session) }} onSaved={onMoved}>
          {isStale ? 'Keep' : isPinned(session) ? 'Unpin' : 'Pin'}
        </MarkButton>{' '}
        <MarkButton ref={dropButton} ids={[session.id]} change={{ dropped: true }} onSaved={onDropped}>
          Drop
        </MarkButton>
      </p>
    </article>
  );
}

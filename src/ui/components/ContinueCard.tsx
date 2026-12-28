import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ageOf, contextOf, copyTextOf, isPinned, isWarmAt, SAFE_SESSION_ID, wakeSentence, type ContinueSession } from '../../core/continue';
import { markedName } from '../../core/marks';
import { formatDayTime, formatTime, formatTokens, WINDOW_LENGTHS, WINDOW_NAMES } from '../../core/wording';
import { useDisplayMode } from '../lib/displayMode';
import { useCopy } from '../lib/useCopy';
import { useNow } from '../lib/useNow';
import { formatClock, formatCountdown, priceTip, projectTip } from '../lib/format';
import { routeFragment } from '../lib/route';
import { CopyByHand } from './CopyByHand';
import { CopyLabel } from './CopyLabel';
import { Icon } from './Icon';
import { MarkButton } from './MarkButton';
import { NameField } from './NameField';
import { Sentence } from './Sentence';
import { OverflowMenu } from './OverflowMenu';
import { NameTip } from './SessionTips';
import { StateChip } from './StateChip';
import { Tip } from './Tip';

/** The working of the context size: the three kinds of input token it adds up, and what is not in it. */
function contextTip({ tokens }: ContinueSession): string {
  const count = (n: number): string => n.toLocaleString('en-US');
  return [
    `uncached input ${count(tokens.input)} + cache reads ${count(tokens.read)} + cache writes ${count(tokens.write)} = ${formatTokens(contextOf({ tokens }))}`,
    "every input token of the session's last request; the last reply is added on top when the session goes on",
  ].join('\n');
}

/** The working of the wake sentence: which price each token count is charged at. */
function wakeTip(s: ContinueSession, isWarm: boolean): string {
  const { wake } = s;
  if (!wake) return `${s.model} has no price-file entry, so there is no dollar figure to show`;
  const cold = `${formatTokens(wake.tokens)} charged at the cache write price of the ${WINDOW_LENGTHS[s.window]} window`;
  return [
    isWarm ? `now: ${formatTokens(wake.tokens)} charged at the cache read price\nonce cold: ${cold}` : cold,
    'output tokens are left out: they are unknown before the reply',
    priceTip(wake.model, wake.price),
  ].join('\n');
}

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
  const countdownTip = isWarm
    ? `from the last request at ${formatClock(session.lastTs)} to the end of its ${WINDOW_NAMES[session.window]} at ${formatClock(session.expiresAt)}`
    : `the ${WINDOW_NAMES[session.window]} of the last request ended on ${formatDayTime(session.expiresAt)}`;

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
        <NameTip session={session} />
        <StateChip state={isWarm ? 'waiting' : 'cold'} />
        {isWarm && <small>{formatCountdown(session.expiresAt - now)} left</small>}
        <Tip tip={countdownTip} of="cache window">
          <Icon name="info" label="about the cache window" />
        </Tip>
      </div>
      <Sentence>
        <small>
          <Tip tip={projectTip(session)}>{session.project}</Tip>, left <Tip tip={`the last request was at ${formatTime(session.lastTs)}`}>{ageOf(now - session.lastTs)}</Tip>, {session.model}
        </small>
      </Sentence>
      <Sentence className="context">
        <Tip tip={contextTip(session)}>{formatTokens(contextOf(session))}</Tip> <small>of context</small>
      </Sentence>
      <Sentence>
        <Tip tip={wakeTip(session, isWarm)}>{wakeSentence(session, now)}</Tip>
      </Sentence>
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

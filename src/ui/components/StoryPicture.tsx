import type { CSSProperties, ReactNode } from 'react';
import { type CardState, type Picture, type SessionCard } from '../../core/concept';
import { Cue, CUE_OF_STATE } from './Cue';

const TURN_NUMBERS = [1, 2, 3, 4, 5, 6];

/** The badge's colour class and its cue: a restoring card is working, a hibernated one reads as cold. */
const STATE_STYLE = {
  'agent working': { state: 'working', cue: CUE_OF_STATE.working },
  restoring: { state: 'working', cue: CUE_OF_STATE.working },
  'waiting for you': { state: 'waiting', cue: CUE_OF_STATE.waiting },
  hibernated: { state: 'hibernated', cue: CUE_OF_STATE.cold },
} as const satisfies Record<CardState, unknown>;

/** A session card; what stands between its meter and its turns (the fuse, the save icon) is its children. */
function Session({ card, children }: { card: SessionCard; children?: ReactNode }) {
  const { state, cue } = STATE_STYLE[card.state];
  const percent = Math.round(card.warmth * 100);
  return (
    <article className={`card session${card.state === 'hibernated' ? ' hibernated' : ''}`}>
      <h3>
        {card.name} <small>{card.model}</small>{' '}
        <span className={`badge state-${state}`}>
          <Cue kind={cue} /> {card.state}
        </span>
      </h3>
      <div className="meter-row">
        <div className="meter" role="meter" aria-label="cache warmth" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={card.place} style={{ '--warmth': card.warmth } as CSSProperties} />
        <span>{card.place}</span>
      </div>
      {children}
      {card.note && <small>{card.note}</small>}
      <ul className="turns" aria-label="turns">
        {TURN_NUMBERS.slice(0, card.turns).map((n) => (
          <li key={n}>{n}</li>
        ))}
        {card.hasRestoredTurn && <li>restored</li>}
      </ul>
    </article>
  );
}

/** What the story shows below its clock. */
export function StoryPicture({ picture }: { picture: Picture }) {
  return picture.session && <Session card={picture.session} />;
}

import type { CSSProperties, ReactNode } from 'react';
import { SIMULATION_LABEL, WAKE_SENTENCE, type Bar, type CardState, type Picture, type SaveCard, type SessionCard } from '../../core/concept';
import { useDisplayMode } from '../lib/displayMode';
import { WorkingContext, type Working } from '../lib/workingStore';
import { Cue, CUE_OF_STATE } from './Cue';
import { Tip } from './Tip';
import { WorkingList } from './WorkingList';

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

function Fuse({ fuse }: { fuse: NonNullable<Picture['fuse']> }) {
  return (
    <div className="fuse-row">
      <div className="fuse" aria-hidden="true" style={{ '--share': fuse.share } as CSSProperties} />
      <div>
        <Tip tip={fuse.working}>{fuse.text}</Tip>
      </div>
    </div>
  );
}

/** A save icon that turns beside "saving", and a tick beside "saved"; the word stands beside the shape, so colour and shape never carry it alone. */
function Saving({ save }: { save: NonNullable<Picture['save']> }) {
  return (
    <div className="saving">
      <svg className="save-icon" viewBox="0 0 24 24" aria-hidden="true" style={{ '--turn': `${save.degrees}deg` } as CSSProperties}>
        {save.state === 'saving' ? <path d="M5 3h11l3 3v15H5z M8 3v6h8V3 M8 21v-7h8v7" /> : <path d="M5 12l5 5 9-10" />}
      </svg>
      <span>{save.text}</span>
    </div>
  );
}

function BarRow({ name, bar, kind }: { name: string; bar: Bar; kind: 'memory' | 'disk' }) {
  return (
    <div className="bar">
      <div className="bar-head">
        <span>{name}</span>
        <span>{bar.text}</span>
      </div>
      <div className={`meter ${kind}`} role="meter" aria-label={name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(bar.fill * 100)} aria-valuetext={bar.text} style={{ '--warmth': bar.fill } as CSSProperties} />
    </div>
  );
}

/** Collects the workings of the figures inside it and prints them together under them in Accessible, as a table row does (TipRow); Regular leaves each in its popover. */
function WithWorkings({ children }: { children: ReactNode }) {
  if (useDisplayMode() === 'regular') return children;
  // Filled while the children render, which React does before it reaches the sibling below.
  const found = new Map<string, Working>();
  return (
    <WorkingContext value={found}>
      {children}
      <Printed found={found} />
    </WorkingContext>
  );
}

function Printed({ found }: { found: Map<string, Working> }) {
  return found.size === 0 ? null : <WorkingList items={[...found.values()]} />;
}

function Save({ save }: { save: SaveCard }) {
  return (
    <article className="card save">
      <WithWorkings>
        <h3 className="wake">
          {WAKE_SENTENCE.lead}<Tip tip={save.restoreWorking}>{save.restore}</Tip>{WAKE_SENTENCE.between}<Tip tip={save.rereadWorking}>{save.reread}</Tip>{WAKE_SENTENCE.tail}
        </h3>
        <p>
          <strong>{save.kind}</strong>, {save.name}
        </p>
        <p>{save.what}</p>
        <div>
          Left {save.left}, <Tip tip={save.sizeWorking}>{save.size}</Tip>, {save.model}
        </div>
      </WithWorkings>
      <p className="simulation">{SIMULATION_LABEL}</p>
    </article>
  );
}

/** What the story shows below its clock: the session card beside the machine, or in the Continue beat the three saves in their place. */
export function StoryPicture({ picture }: { picture: Picture }) {
  const { session, memory, disk, fuse, save, saves, fork } = picture;
  if (saves) {
    return (
      <div className="saves">
        {saves.map((card) => (
          <Save key={card.kind} save={card} />
        ))}
      </div>
    );
  }
  if (!session || !memory || !disk) return null;
  return (
    <div className="picture">
      <div className="session-stack">
        <Session card={session}>
          {fuse && <Fuse fuse={fuse} />}
          {save && <Saving save={save} />}
        </Session>
        {fork && fork.progress > 0 && (
          <div className="fork" style={{ '--progress': fork.progress } as CSSProperties}>
            <div className="fork-link" aria-hidden="true" />
            <p className="save-block">{fork.block}</p>
            <div className="fork-link" aria-hidden="true" />
            <Session card={fork.second} />
          </div>
        )}
      </div>
      <div className="card machine">
        <BarRow name="Memory" bar={memory} kind="memory" />
        <BarRow name="Disk" bar={disk} kind="disk" />
      </div>
    </div>
  );
}

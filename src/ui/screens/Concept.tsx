import { useState, type CSSProperties, type KeyboardEvent } from 'react';
import { BEAT_IDS, BEATS, beatIndexAt, beatOf, CONCEPT_TITLE, LAST_BEAT, MADE_UP_NOTE, pictureAt, SIMULATION_LABEL, STILLS, STORY_MS, stillOf, type BeatId, type CardState, type SessionCard } from '../../core/concept';
import { Column } from '../components/Column';
import { Cue, CUE_OF_STATE } from '../components/Cue';
import { usePlayback, useStillsOnly } from '../lib/usePlayback';

/** The beat a key moves to from the beat the story stands in; Home and End go to the first and the last. */
const KEY_BEAT: Record<string, (index: number) => number> = {
  ArrowRight: (i) => i + 1,
  ArrowUp: (i) => i + 1,
  PageUp: (i) => i + 1,
  ArrowLeft: (i) => i - 1,
  ArrowDown: (i) => i - 1,
  PageDown: (i) => i - 1,
  Home: () => 0,
  End: () => LAST_BEAT,
};
/** The Play button takes only the keys that go sideways, so the page keeps the others. */
const BUTTON_KEYS = ['ArrowLeft', 'ArrowRight'];

const TURN_NUMBERS = [1, 2, 3, 4, 5, 6];

function Label() {
  return <p className="simulation">{SIMULATION_LABEL}</p>;
}

/** The badge's colour class and its cue: a restoring card is working, a hibernated one reads as cold. */
const STATE_STYLE = {
  'agent working': { state: 'working', cue: CUE_OF_STATE.working },
  restoring: { state: 'working', cue: CUE_OF_STATE.working },
  'waiting for you': { state: 'waiting', cue: CUE_OF_STATE.waiting },
  hibernated: { state: 'hibernated', cue: CUE_OF_STATE.cold },
} as const satisfies Record<CardState, unknown>;

function Session({ card }: { card: SessionCard }) {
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
      <ul className="turns" aria-label="turns">
        {TURN_NUMBERS.slice(0, card.turns).map((n) => (
          <li key={n}>{n}</li>
        ))}
        {card.hasRestoredTurn && <li>restored</li>}
      </ul>
    </article>
  );
}

/** The Concept walkthrough: a simulation of saves for local models, played from data in core. It asks the server for nothing. */
export function Concept({ beat }: { beat?: BeatId }) {
  const [moment, setMoment] = useState(beat ? stillOf(BEAT_IDS.indexOf(beat)) : 0);
  const isStills = useStillsOnly();
  // Stills only: the moment held is the still of the beat the story stands in, so switching the mode off leaves the picture where it was.
  const still = stillOf(beatIndexAt(moment));
  if (isStills && moment !== still) setMoment(still);
  const playback = usePlayback(moment, STORY_MS, setMoment, { length: STORY_MS, stills: STILLS });
  const index = beatIndexAt(moment);
  const current = beatOf(index);
  const picture = pictureAt(moment);
  const where = `Beat ${index + 1} of ${BEATS.length}: ${current.name}`;

  function onKey(e: KeyboardEvent<HTMLElement>, keys?: string[]) {
    const to = KEY_BEAT[e.key];
    if (!to || (keys && !keys.includes(e.key)) || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    playback.pause();
    setMoment(stillOf(to(index)));
  }

  return (
    <Column title={CONCEPT_TITLE}>
      <section className="panel stage">
        <Label />
        <h2>The story</h2>
        <div className="slider">
          <label htmlFor="story">Story</label>
          <input
            id="story"
            type="range"
            min={0}
            max={STORY_MS}
            step={50}
            value={moment}
            aria-valuetext={where}
            onChange={(e) => {
              playback.pause();
              setMoment(Number(e.target.value));
            }}
            onKeyDown={(e) => onKey(e)}
          />
          <output htmlFor="story" aria-live="off">
            {where}
          </output>
          <button type="button" onClick={playback.toggle} onKeyDown={(e) => onKey(e, BUTTON_KEYS)}>
            {playback.playing ? 'Pause' : 'Play'}
          </button>
        </div>
        <p role="status" className="caption">
          {current.caption}
        </p>
        <p>
          Clock <strong className="clock">{picture.clock}</strong>
        </p>
        {picture.session && <Session card={picture.session} />}
        <p className="simulation">
          {SIMULATION_LABEL}. {MADE_UP_NOTE}
        </p>
      </section>
      <section className="panel">
        <Label />
        <h2>What exists today, for hosted sessions</h2>
        <ul>
          <li>The clock that says when a session&apos;s cache goes cold.</li>
          <li>The wake cost: what the next message costs after that.</li>
          <li>A notification before a cache goes cold.</li>
        </ul>
        <p>A hosted session is one whose model runs on a provider&apos;s servers, such as Claude.</p>
      </section>
      <section className="panel">
        <Label />
        <h2>What this needs</h2>
        <ul>
          <li>A local model server that can save a session to disk and restore it.</li>
          <li>A measurement on your machine showing that restoring is faster than reading again.</li>
        </ul>
      </section>
    </Column>
  );
}

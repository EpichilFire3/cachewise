import { useState, type KeyboardEvent } from 'react';
import { BEAT_IDS, BEATS, beatIndexAt, beatOf, CONCEPT_TITLE, LAST_BEAT, MADE_UP_NOTE, pictureAt, SIMULATION_LABEL, STILLS, STORY_MS, stillOf, type BeatId } from '../../core/concept';
import { Column } from '../components/Column';
import { StoryPicture } from '../components/StoryPicture';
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

function Label() {
  return <p className="simulation">{SIMULATION_LABEL}</p>;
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
        <StoryPicture picture={picture} />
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
        <Label />
      </section>
    </Column>
  );
}

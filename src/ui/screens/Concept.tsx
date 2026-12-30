import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { BANNER, CONCEPT_TITLE, momentAt, sceneIndex, SCENES, stageAt, stepIndexAt, STILLS, TOTAL_MS, type SceneId } from '../../core/concept';
import { Column } from '../components/Column';
import { Icon, type IconName } from '../components/Icon';
import { SceneStage } from '../components/SceneStage';
import { routeFragment } from '../lib/route';
import { usePlayback, useStillsOnly } from '../lib/usePlayback';

const SCENE_ICONS: Record<SceneId, IconName> = { save: 'save', 'keep-warm': 'flame', flush: 'archive', 'auto-flush': 'rotate-ccw', auto: 'gauge', 'clean-history': 'check', thinner: 'copy', 'break-preview': 'triangle-alert', 'cache-budget': 'activity' };

const startOf = (id: SceneId | undefined): number => SCENES[id ? sceneIndex(id) : 0]?.start ?? 0;

/** The step of the whole run a moment stands in, counted over all scenes. A finished play stands past the last still, in the last step. */
const stillIndex = (ms: number): number => Math.min(STILLS.filter((still) => still < ms).length, STILLS.length - 1);

/** The concept: nine scenes of a mock agent window, played from data in core. It asks the server for nothing. */
export function Concept({ scene: named }: { scene?: SceneId }) {
  const isStills = useStillsOnly();
  const [position, setPosition] = useState(startOf(named));
  const playback = usePlayback(position, TOTAL_MS, setPosition, { length: TOTAL_MS, isStarted: true });
  if (isStills) {
    // Nothing plays: the position is the still of the step it stands in.
    if (playback.playing) playback.pause();
    const still = STILLS[stillIndex(position)] ?? 0;
    if (position !== still) setPosition(still);
  }

  const { scene, elapsed } = momentAt(position);
  const stepNow = stepIndexAt(scene.id, elapsed);
  const isLastStep = stillIndex(position) === STILLS.length - 1;
  const player = useRef<HTMLElement>(null);

  // The address names another scene than it did: a link, Back or Forward. With stills only, the lines above undo the play.
  const [address, setAddress] = useState(named);
  if (named !== address) {
    setAddress(named);
    if (startOf(named) !== scene.start) playback.playFrom(startOf(named));
  }

  /** The person's own choice of a scene, which the address then names. */
  function pick(id: SceneId) {
    playback.playFrom(startOf(id));
    window.location.hash = routeFragment({ name: 'concept', scene: id });
  }

  function step(by: number) {
    // Past the last step there is nothing, and a press there must not wind a finished play back into it.
    if (by > 0 && isLastStep) return;
    // Next is disabled on the last step: the player takes the focus, so the keys keep working.
    if (by > 0 && stillIndex(position) + by === STILLS.length - 1) player.current?.focus();
    playback.pause();
    setPosition(STILLS[Math.min(Math.max(stillIndex(position) + by, 0), STILLS.length - 1)] ?? 0);
  }

  function onKey(e: KeyboardEvent<HTMLElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      step(e.key === 'ArrowRight' ? 1 : -1);
    } else if (e.key === ' ' && e.target === e.currentTarget) {
      // On one of the player's buttons Space presses that button.
      e.preventDefault();
      if (!isStills) playback.toggle();
    }
  }

  const isOver = !playback.playing && position >= TOTAL_MS;
  const playLabel = playback.playing ? 'Pause' : isOver ? 'Replay' : 'Play';

  return (
    <Column title={CONCEPT_TITLE}>
      <p className="banner">
        <Icon name="info" /> {BANNER}
      </p>
      <section ref={player} className="panel player" aria-label="Scene player" tabIndex={0} onKeyDown={onKey}>
        <SceneStage stage={stageAt(scene.id, elapsed)} />
        <h2>{scene.title}</h2>
        <p className="caption" aria-live={playback.playing ? 'off' : 'polite'}>
          {scene.steps[stepNow]?.caption}
        </p>
        <div className="transport">
          {isStills ? (
            <p>Motion is off: step with Back and Next.</p>
          ) : (
            <button type="button" className="primary with-icon" onClick={playback.toggle}>
              <Icon name={playback.playing ? 'pause' : 'play'} /> {playLabel}
            </button>
          )}
          <button type="button" className="with-icon" onClick={() => step(-1)}>
            <Icon name="chevron-left" /> Back
          </button>
          <button type="button" className="with-icon" disabled={isLastStep} onClick={() => step(1)}>
            <Icon name="chevron-right" /> Next
          </button>
          <div className="track">
            {SCENES.map((s, i) => (
              <button
                key={s.id}
                type="button"
                className="segment"
                aria-label={`Scene ${i + 1}: ${s.title}`}
                aria-current={s.id === scene.id ? 'step' : undefined}
                style={{ '--fill': Math.min(1, Math.max(0, (position - s.start) / s.length)) } as CSSProperties}
                onClick={() => pick(s.id)}
              />
            ))}
          </div>
        </div>
        <p>
          Today: {scene.today.text} <a href={routeFragment({ name: scene.today.link })}>{scene.today.label}</a>
        </p>
      </section>
      <ol className="scenes" aria-label="Scenes">
        {SCENES.map((s, i) => (
          <li key={s.id}>
            <button type="button" className="with-icon" aria-current={s.id === scene.id ? 'step' : undefined} onClick={() => pick(s.id)}>
              <span>{i + 1}</span> <Icon name={SCENE_ICONS[s.id]} /> {s.title}
            </button>
          </li>
        ))}
      </ol>
    </Column>
  );
}

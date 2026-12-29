import { useEffect, useRef, useState } from 'react';
import { useDisplayMode } from './displayMode';
import { useReducedMotion } from './useReducedMotion';

/** Reduced motion visits these shares of the range. */
const STILL_SHARES = [0.25, 0.5, 0.75, 1];
/** Fewest still positions a reduced-motion play visits. */
const MIN_STOPS = 3;

/** The marks after the start; when fewer than MIN_STOPS remain, MIN_STOPS evenly spaced positions from the start to the end instead. */
function stillStops(from: number, max: number): number[] {
  const marks = STILL_SHARES.map((share) => Math.round(share * max)).filter((stop) => stop > from);
  if (marks.length >= MIN_STOPS) return marks;
  return [...new Set(Array.from({ length: MIN_STOPS }, (_, i) => Math.round(from + ((max - from) * (i + 1)) / MIN_STOPS)))];
}

export interface PlaybackShape {
  /** The time the whole range takes; a play runs at that pace from wherever the value stands. */
  length: number;
  /** A play that is running when the page opens. */
  isStarted?: boolean;
}

interface Playback {
  playing: boolean;
  toggle: () => void;
  pause: () => void;
  /** Moves the value there and plays on from it, whether or not a play was running. */
  playFrom: (value: number) => void;
}

/** Whether pictures are stills only: reduced motion is asked for, or Accessible, which turns animation off whatever the operating system asks (Behaviour 18). */
export function useStillsOnly(): boolean {
  const asksReduced = useReducedMotion();
  return useDisplayMode() === 'accessible' || asksReduced;
}

/**
 * Moves a value from where it is to `max` at the shape's pace, once. With stills only it steps through the still positions instead.
 * Unless the shape says it is started, nothing starts until `toggle` or `playFrom` is called.
 */
export function usePlayback(value: number, max: number, setValue: (value: number) => void, shape: PlaybackShape): Playback {
  const reduced = useStillsOnly();
  const [playing, setPlaying] = useState(shape.isStarted ?? false);
  // Counts the calls of playFrom, so a play already running starts again from the new value.
  const [run, setRun] = useState(0);
  const { length } = shape;
  // Where the value stands, read when a play starts, so the frames that move the value do not restart it.
  const standing = useRef(value);
  useEffect(() => {
    standing.current = value;
  });

  useEffect(() => {
    if (!playing) return;
    const from = standing.current;
    const done = () => setPlaying(false);
    if (reduced) {
      const stops = stillStops(from, max);
      const stepMs = length / STILL_SHARES.length;
      const timers = stops.map((stop, i) =>
        setTimeout(() => {
          setValue(stop);
          if (i === stops.length - 1) done();
        }, (i + 1) * stepMs),
      );
      return () => timers.forEach(clearTimeout);
    }
    const duration = (length * (max - from)) / max;
    const started = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const share = Math.min(1, Math.max(0, (now - started) / duration));
      setValue(Math.round(from + (max - from) * share));
      if (share < 1) frame = requestAnimationFrame(tick);
      else done();
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, run, max, reduced, setValue, length]);

  function toggle() {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (value >= max) setValue(0);
    setPlaying(true);
  }

  function playFrom(next: number) {
    setValue(next);
    setRun((n) => n + 1);
    setPlaying(true);
  }

  return { playing, toggle, pause: () => setPlaying(false), playFrom };
}

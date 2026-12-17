import { useEffect, useState } from 'react';
import { useDisplayMode } from './displayMode';
import { useReducedMotion } from './useReducedMotion';

const PLAY_MS = 8000;
/** Reduced motion visits these shares of the slider's range, which is twice the window: so from 0 one stop is before the cache goes cold and one after. */
const STILL_SHARES = [0.25, 0.5, 0.75, 1];
const STILL_MS = PLAY_MS / STILL_SHARES.length;
/** Fewest still positions a reduced-motion play visits. */
const MIN_STOPS = 3;

/** The marks after the start; when fewer than MIN_STOPS remain, MIN_STOPS evenly spaced positions from the start to the end instead. */
function stillStops(from: number, max: number): number[] {
  const marks = STILL_SHARES.map((share) => Math.round(share * max)).filter((stop) => stop > from);
  if (marks.length >= MIN_STOPS) return marks;
  return [...new Set(Array.from({ length: MIN_STOPS }, (_, i) => Math.round(from + ((max - from) * (i + 1)) / MIN_STOPS)))];
}

interface Playback {
  playing: boolean;
  toggle: () => void;
  pause: () => void;
}

/**
 * Moves a value from where it is to `max` in about eight seconds, once. With reduced motion, or in Accessible, it steps through three to six
 * still positions instead. Nothing starts until `toggle` is called.
 */
export function usePlayback(value: number, max: number, setValue: (value: number) => void): Playback {
  // Accessible turns animation off whatever the operating system asks (Behaviour 18), so it plays as reduced motion does.
  const asksReduced = useReducedMotion();
  const reduced = useDisplayMode() === 'accessible' || asksReduced;
  const [from, setFrom] = useState<number | null>(null);

  useEffect(() => {
    if (from === null) return;
    const done = () => setFrom(null);
    if (reduced) {
      const stops = stillStops(from, max);
      const timers = stops.map((stop, i) =>
        setTimeout(() => {
          setValue(stop);
          if (i === stops.length - 1) done();
        }, (i + 1) * STILL_MS),
      );
      return () => timers.forEach(clearTimeout);
    }
    const started = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const progress = Math.min(1, Math.max(0, (now - started) / PLAY_MS));
      setValue(Math.round(from + (max - from) * progress));
      if (progress < 1) frame = requestAnimationFrame(tick);
      else done();
    });
    return () => cancelAnimationFrame(frame);
  }, [from, max, reduced, setValue]);

  function toggle() {
    if (from !== null) {
      setFrom(null);
      return;
    }
    const start = value >= max ? 0 : value;
    setValue(start);
    setFrom(start);
  }

  return { playing: from !== null, toggle, pause: () => setFrom(null) };
}

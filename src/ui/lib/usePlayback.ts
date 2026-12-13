import { useEffect, useState } from 'react';
import { useReducedMotion } from './useReducedMotion';

const PLAY_MS = 8000;
/** Reduced motion visits these shares of the window, so one is before the cache goes cold and one after. */
const STILL_SHARES = [0.5, 1, 1.5, 2];
const STILL_MS = PLAY_MS / STILL_SHARES.length;

interface Playback {
  playing: boolean;
  toggle: () => void;
  pause: () => void;
}

/**
 * Moves a value from where it is to `max` in about eight seconds, once. With reduced motion it steps through a few
 * still positions at half-window marks instead. Nothing starts until `toggle` is called.
 */
export function usePlayback(value: number, max: number, setValue: (value: number) => void): Playback {
  const reduced = useReducedMotion();
  const [from, setFrom] = useState<number | null>(null);

  useEffect(() => {
    if (from === null) return;
    const done = () => setFrom(null);
    if (reduced) {
      const stops = STILL_SHARES.map((share) => Math.round((share * max) / 2)).filter((stop) => stop > from);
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

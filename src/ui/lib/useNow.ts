import { useSyncExternalStore } from 'react';

let now = Date.now();

function subscribe(onChange: () => void): () => void {
  now = Date.now();
  const timer = setInterval(() => {
    now = Date.now();
    onChange();
  }, 1000);
  return () => clearInterval(timer);
}

/** The time, ticking every second, for countdowns. */
export const useNow = (): number => useSyncExternalStore(subscribe, () => now, () => now);
